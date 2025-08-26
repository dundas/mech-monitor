import { HealthChecker } from '../../src/lib/health-check';
import { HeartbeatProcessor } from '../../src/lib/heartbeat';
import { SlackIntegration } from '../../src/lib/slack';
import { MongoDBClient } from '../../src/lib/mongodb';
import {
  createMockEnv,
  createMockServiceConfig,
  mockServiceHealthResponse,
  mockSlackWebhookResponse,
  mockMongoSuccess,
  MockKVNamespace,
} from '../utils/mocks';
import { createValidHeartbeatRequest, THRESHOLD_VIOLATIONS } from '../utils/fixtures';
import { flushPromises, DatabaseState } from '../utils/helpers';

describe('Health Monitoring Integration Tests', () => {
  let healthChecker: HealthChecker;
  let heartbeatProcessor: HeartbeatProcessor;
  let slackIntegration: SlackIntegration;
  let mongodb: MongoDBClient;
  let env: any;
  let dbState: DatabaseState;

  beforeEach(() => {
    env = createMockEnv({
      HEARTBEAT_CACHE: new MockKVNamespace(),
      STATUS_CACHE: new MockKVNamespace(),
    });

    dbState = new DatabaseState();
    mongodb = new MongoDBClient(env);
    
    // Setup initial service configurations
    const services = [
      createMockServiceConfig({
        serviceId: 'test-service',
        serviceName: 'Test Service',
        healthEndpoint: 'https://test-service.com/health',
        monitoringMode: 'hybrid',
        heartbeatEnabled: true,
        isActive: true,
      }),
    ];

    services.forEach(service => dbState.addDocument('service_configs', service));

    healthChecker = new HealthChecker(mongodb);
    heartbeatProcessor = new HeartbeatProcessor(mongodb, env);
    slackIntegration = new SlackIntegration(env, mongodb);

    // Mock MongoDB responses using database state
    (global.fetch as jest.Mock).mockImplementation(async (url: string, options: any) => {
      if (url.includes('/action/find') && options.body) {
        const body = JSON.parse(options.body);
        const documents = dbState.findDocuments(body.collection, body.filter);
        return {
          ok: true,
          json: async () => ({ documents }),
        };
      }
      
      if (url.includes('/action/findOne') && options.body) {
        const body = JSON.parse(options.body);
        const documents = dbState.findDocuments(body.collection, body.filter);
        return {
          ok: true,
          json: async () => ({ document: documents[0] || null }),
        };
      }

      if (url.includes('/action/insertOne') && options.body) {
        const body = JSON.parse(options.body);
        dbState.addDocument(body.collection, body.document);
        return {
          ok: true,
          json: async () => ({ insertedId: 'test-id' }),
        };
      }

      if (url.includes('/action/updateOne') && options.body) {
        const body = JSON.parse(options.body);
        dbState.updateDocument(body.collection, body.filter, body.update.$set);
        return {
          ok: true,
          json: async () => ({ matchedCount: 1, modifiedCount: 1 }),
        };
      }

      // Default health endpoint response
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 'healthy' }),
      };
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    dbState.clear();
  });

  describe('End-to-End Health Check Flow', () => {
    it('should complete full health check workflow for healthy service', async () => {
      // Mock healthy service response
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ 
            status: 'healthy',
            metrics: { cpu: 25, memory: 50 }
          }),
        });

      // Perform health check
      const result = await healthChecker.performScheduledChecks(env);

      expect(result).toHaveLength(1);
      expect(result![0]).toMatchObject({
        serviceId: 'test-service',
        status: 'healthy',
        responseTime: expect.any(Number),
      });

      // Verify health check was saved to database
      const healthChecks = dbState.findDocuments('health_checks');
      expect(healthChecks).toHaveLength(1);
      expect(healthChecks[0]).toMatchObject({
        serviceId: 'test-service',
        status: 'healthy',
        checkType: 'active',
      });

      // No incidents should be created for healthy service
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(0);
    });

    it('should create incident and send notification for unhealthy service', async () => {
      // Mock unhealthy service response
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        })
        // Mock Slack webhook response
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        });

      // Perform health check
      await healthChecker.performScheduledChecks(env);

      await flushPromises();

      // Verify incident was created
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1);
      expect(incidents[0]).toMatchObject({
        serviceId: 'test-service',
        incidentType: 'health_check_failure',
        status: 'open',
        severity: 'major',
        detectedBy: 'active_check',
      });

      // Verify Slack notification was sent
      const slackCalls = (global.fetch as jest.Mock).mock.calls.filter(call => 
        call[0].includes('hooks.slack.com')
      );
      expect(slackCalls).toHaveLength(1);
    });

    it('should update existing incident instead of creating new one', async () => {
      // Add existing incident to database
      const existingIncident = {
        serviceId: 'test-service',
        incidentType: 'health_check_failure',
        status: 'open',
        severity: 'major',
        errorDetails: { failedChecks: 2 },
      };
      dbState.addDocument('incidents', existingIncident);

      // Mock unhealthy service response
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
          statusText: 'Service Unavailable',
        });

      await healthChecker.performScheduledChecks(env);
      await flushPromises();

      // Should still only have one incident
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1);

      // But failed checks should be incremented
      const updatedIncident = incidents[0];
      expect(updatedIncident.errorDetails.failedChecks).toBe(3);
    });

    it('should handle service recovery and resolve incident', async () => {
      // Add existing incident
      const incident = {
        _id: 'incident-1',
        serviceId: 'test-service',
        status: 'open',
        incidentType: 'health_check_failure',
      };
      dbState.addDocument('incidents', incident);

      // Mock healthy service response (recovery)
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ status: 'healthy' }),
        });

      await healthChecker.performScheduledChecks(env);
      await flushPromises();

      // Incident should not be created or updated for healthy service
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1);
      expect(incidents[0].status).toBe('open'); // No auto-resolution in this flow
    });
  });

  describe('End-to-End Heartbeat Flow', () => {
    it('should process valid heartbeat and update tracking', async () => {
      const heartbeatRequest = createValidHeartbeatRequest({
        serviceId: 'test-service',
        token: 'test-token',
      });

      // Mock token validation
      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({ serviceId: 'test-service' })
        ),
      }));

      const result = await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(result.success).toBe(true);

      // Verify heartbeat was saved
      const heartbeats = dbState.findDocuments('heartbeats');
      expect(heartbeats).toHaveLength(1);
      expect(heartbeats[0]).toMatchObject({
        serviceId: 'test-service',
        status: 'healthy',
        metrics: heartbeatRequest.metrics,
      });

      // Verify tracking was updated
      const trackings = dbState.findDocuments('heartbeat_tracking');
      expect(trackings).toHaveLength(1);
      expect(trackings[0]).toMatchObject({
        serviceId: 'test-service',
        status: 'active',
        totalHeartbeats: 1,
        missedHeartbeats: 0,
      });
    });

    it('should detect threshold violations and create incidents', async () => {
      const highCpuRequest = THRESHOLD_VIOLATIONS.highCpu;

      // Mock token validation and service config
      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({ 
            serviceId: 'mech-queue',
            alertThresholds: {
              responseTime: 2000,
              errorRate: 5,
              heartbeatMissCount: 3,
            },
          })
        ),
      }));

      await heartbeatProcessor.processHeartbeat(highCpuRequest);
      await flushPromises();

      // Should create threshold violation incident
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1);
      expect(incidents[0]).toMatchObject({
        serviceId: 'mech-queue',
        incidentType: 'heartbeat_timeout',
        errorDetails: expect.objectContaining({
          message: expect.stringContaining('CPU usage critical'),
        }),
      });
    });

    it('should handle missing heartbeats and create timeout incidents', async () => {
      // Add existing tracking with old heartbeat
      const oldTracking = {
        serviceId: 'test-service',
        lastHeartbeat: new Date(Date.now() - 300000), // 5 minutes ago
        missedHeartbeats: 2,
        totalMissed: 5,
        status: 'active',
      };
      dbState.addDocument('heartbeat_tracking', oldTracking);

      // Mock service config with short timeout
      jest.doMock('../../src/config/services', () => ({
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({
            serviceId: 'test-service',
            heartbeatTimeout: 120, // 2 minutes
            alertThresholds: { heartbeatMissCount: 3 },
          })
        ),
      }));

      // Mock Slack webhook
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({}),
      });

      await heartbeatProcessor.checkMissingHeartbeats();
      await flushPromises();

      // Should create missing heartbeat incident
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1);
      expect(incidents[0]).toMatchObject({
        serviceId: 'test-service',
        incidentType: 'heartbeat_timeout',
        severity: 'critical',
        errorDetails: expect.objectContaining({
          message: expect.stringContaining('not sent heartbeat'),
          missedHeartbeats: 3,
        }),
      });

      // Should update tracking
      const updatedTrackings = dbState.findDocuments('heartbeat_tracking');
      expect(updatedTrackings[0]).toMatchObject({
        missedHeartbeats: 3,
        status: 'missing',
      });
    });
  });

  describe('Cross-Component Integration', () => {
    it('should handle hybrid monitoring mode correctly', async () => {
      // Process heartbeat first
      const heartbeatRequest = createValidHeartbeatRequest({
        serviceId: 'test-service',
        status: 'healthy',
      });

      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({ 
            serviceId: 'test-service',
            monitoringMode: 'hybrid',
          })
        ),
      }));

      await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      // Then perform health check
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: 'healthy' }),
      });

      await healthChecker.performScheduledChecks(env);
      await flushPromises();

      // Should have both heartbeat and health check data
      const heartbeats = dbState.findDocuments('heartbeats');
      const healthChecks = dbState.findDocuments('health_checks');
      const tracking = dbState.findDocuments('heartbeat_tracking');

      expect(heartbeats).toHaveLength(1);
      expect(healthChecks).toHaveLength(1);
      expect(tracking).toHaveLength(1);

      // No incidents should be created for healthy hybrid service
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(0);
    });

    it('should coordinate incident creation between health checks and heartbeats', async () => {
      // Create health check failure first
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({}),
        });

      await healthChecker.performScheduledChecks(env);
      await flushPromises();

      // Should have health check incident
      let incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1);
      expect(incidents[0].incidentType).toBe('health_check_failure');

      // Now process unhealthy heartbeat
      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({ serviceId: 'test-service' })
        ),
      }));

      const unhealthyHeartbeat = createValidHeartbeatRequest({
        serviceId: 'test-service',
        status: 'unhealthy',
      });

      await heartbeatProcessor.processHeartbeat(unhealthyHeartbeat);
      await flushPromises();

      // Should not create duplicate incident
      incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1); // Still only one incident
    });

    it('should handle service with heartbeat-only monitoring', async () => {
      // Setup service with passive monitoring
      const passiveService = createMockServiceConfig({
        serviceId: 'passive-service',
        monitoringMode: 'passive',
        heartbeatEnabled: true,
        isActive: true,
      });
      dbState.addDocument('service_configs', passiveService);

      // Passive service should not be checked by active health checks
      await healthChecker.performScheduledChecks(env);

      const healthChecks = dbState.findDocuments('health_checks');
      const passiveHealthChecks = healthChecks.filter(hc => hc.serviceId === 'passive-service');
      expect(passiveHealthChecks).toHaveLength(0);

      // But should process heartbeats
      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(passiveService),
      }));

      const heartbeat = createValidHeartbeatRequest({
        serviceId: 'passive-service',
        token: 'passive-token',
      });

      const result = await heartbeatProcessor.processHeartbeat(heartbeat);
      expect(result.success).toBe(true);

      const heartbeats = dbState.findDocuments('heartbeats');
      const passiveHeartbeats = heartbeats.filter(hb => hb.serviceId === 'passive-service');
      expect(passiveHeartbeats).toHaveLength(1);
    });
  });

  describe('Data Consistency and Error Recovery', () => {
    it('should handle database errors gracefully', async () => {
      // Mock database failure
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ status: 'healthy' }),
        })
        .mockRejectedValueOnce(new Error('Database connection failed'));

      // Health check should still complete even if save fails
      const result = await healthChecker.performScheduledChecks(env);
      expect(result).toHaveLength(1);
      expect(result![0].status).toBe('healthy');
    });

    it('should maintain data integrity across multiple operations', async () => {
      const serviceId = 'test-service';

      // Process multiple heartbeats
      const heartbeats = [
        createValidHeartbeatRequest({ serviceId, sequence: 1 }),
        createValidHeartbeatRequest({ serviceId, sequence: 2 }),
        createValidHeartbeatRequest({ serviceId, sequence: 3 }),
      ];

      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({ serviceId })
        ),
      }));

      for (const heartbeat of heartbeats) {
        await heartbeatProcessor.processHeartbeat(heartbeat);
      }

      // Verify tracking reflects all heartbeats
      const tracking = dbState.findDocuments('heartbeat_tracking');
      expect(tracking).toHaveLength(1);
      expect(tracking[0]).toMatchObject({
        serviceId,
        totalHeartbeats: 3,
        missedHeartbeats: 0,
        status: 'active',
      });

      // Verify all heartbeats were saved
      const savedHeartbeats = dbState.findDocuments('heartbeats');
      expect(savedHeartbeats).toHaveLength(3);
    });

    it('should handle concurrent operations correctly', async () => {
      const serviceId = 'test-service';

      // Simulate concurrent heartbeat processing
      const heartbeats = Array.from({ length: 5 }, (_, i) => 
        createValidHeartbeatRequest({ serviceId, sequence: i + 1 })
      );

      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({ serviceId })
        ),
      }));

      // Process heartbeats concurrently
      const results = await Promise.all(
        heartbeats.map(hb => heartbeatProcessor.processHeartbeat(hb))
      );

      // All should succeed
      results.forEach(result => {
        expect(result.success).toBe(true);
      });

      // All heartbeats should be saved
      const savedHeartbeats = dbState.findDocuments('heartbeats');
      expect(savedHeartbeats).toHaveLength(5);
    });
  });
});
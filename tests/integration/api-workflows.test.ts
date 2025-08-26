import { MongoDBClient } from '../../src/lib/mongodb';
import { HeartbeatProcessor } from '../../src/lib/heartbeat';
import { HealthChecker } from '../../src/lib/health-check';
import {
  createMockEnv,
  createMockServiceConfig,
  MockKVNamespace,
} from '../utils/mocks';
import { 
  createValidHeartbeatRequest, 
  createReportedIssue,
  SAMPLE_HEALTH_RESPONSES,
  SCENARIOS 
} from '../utils/fixtures';
import { DatabaseState, flushPromises } from '../utils/helpers';

// Import the monitor worker
let monitorWorker: any;

describe('API Workflows Integration Tests', () => {
  let env: any;
  let dbState: DatabaseState;
  let mockStatusCache: MockKVNamespace;
  let mockHeartbeatCache: MockKVNamespace;

  beforeEach(async () => {
    mockStatusCache = new MockKVNamespace();
    mockHeartbeatCache = new MockKVNamespace();
    
    env = createMockEnv({
      STATUS_CACHE: mockStatusCache,
      HEARTBEAT_CACHE: mockHeartbeatCache,
    });

    dbState = new DatabaseState();
    
    // Setup test data
    const services = [
      createMockServiceConfig({
        serviceId: 'mech-queue',
        serviceName: 'Queue Service',
        monitoringMode: 'hybrid',
        heartbeatEnabled: true,
        isActive: true,
      }),
      createMockServiceConfig({
        serviceId: 'mech-llm',
        serviceName: 'LLM Service',
        monitoringMode: 'passive',
        heartbeatEnabled: true,
        isActive: true,
      }),
    ];

    services.forEach(service => dbState.addDocument('service_configs', service));

    // Mock MongoDB API responses
    (global.fetch as jest.Mock).mockImplementation(async (url: string, options: any) => {
      // Handle MongoDB Data API calls
      if (url.includes('mongodb-api.com') && options?.body) {
        const body = JSON.parse(options.body);
        
        if (url.includes('/action/find')) {
          const documents = dbState.findDocuments(body.collection, body.filter);
          const result = { documents };
          
          // Apply sort and limit
          if (body.sort && body.sort.timestamp === -1) {
            result.documents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          }
          if (body.sort && body.sort.receivedAt === -1) {
            result.documents.sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime());
          }
          if (body.sort && body.sort.detectedAt === -1) {
            result.documents.sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime());
          }
          if (body.limit) {
            result.documents = result.documents.slice(0, body.limit);
          }
          
          return {
            ok: true,
            json: async () => result,
          };
        }
        
        if (url.includes('/action/findOne')) {
          const documents = dbState.findDocuments(body.collection, body.filter);
          return {
            ok: true,
            json: async () => ({ document: documents[0] || null }),
          };
        }
        
        if (url.includes('/action/insertOne')) {
          const docWithId = { ...body.document, _id: `id_${Math.random().toString(36).substr(2, 9)}` };
          dbState.addDocument(body.collection, docWithId);
          return {
            ok: true,
            json: async () => ({ insertedId: docWithId._id }),
          };
        }
        
        if (url.includes('/action/updateOne')) {
          dbState.updateDocument(body.collection, body.filter, body.update.$set);
          return {
            ok: true,
            json: async () => ({ matchedCount: 1, modifiedCount: 1 }),
          };
        }
        
        if (url.includes('/action/aggregate')) {
          // Simple aggregation for dashboard metrics
          if (body.collection === 'health_checks') {
            return {
              ok: true,
              json: async () => ({ 
                documents: [{ 
                  _id: null, 
                  avgResponseTime: 150,
                  totalChecks: 100,
                  failedChecks: 5 
                }] 
              }),
            };
          }
          return {
            ok: true,
            json: async () => ({ documents: [] }),
          };
        }
      }

      // Handle Slack webhooks
      if (url.includes('hooks.slack.com')) {
        return {
          ok: true,
          json: async () => ({}),
        };
      }

      // Handle service health endpoints
      if (url.includes('mech-queue.com/health')) {
        return {
          ok: true,
          status: 200,
          json: async () => SAMPLE_HEALTH_RESPONSES.healthy,
        };
      }

      // Default response
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
      };
    });

    // Import the monitor worker after mocks are set up
    monitorWorker = (await import('../../src/workers/monitor')).default;
  });

  afterEach(() => {
    jest.clearAllMocks();
    dbState.clear();
    mockStatusCache.clear();
    mockHeartbeatCache.clear();
  });

  describe('Heartbeat API Workflow', () => {
    it('should handle complete heartbeat submission flow', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'mech-queue',
        token: 'queue-service-token',
        status: 'healthy',
      });

      // Mock token validation
      jest.doMock('../../src/config/services', () => ({
        validateHeartbeatToken: jest.fn().mockReturnValue(true),
        getServiceConfig: jest.fn().mockReturnValue(
          createMockServiceConfig({ serviceId: 'mech-queue' })
        ),
      }));

      const request = new Request('https://monitor.mech.is/api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(heartbeatData),
      });

      const response = await monitorWorker.fetch(request, env);
      expect(response.status).toBe(200);

      const result = await response.json();
      expect(result.success).toBe(true);

      await flushPromises();

      // Verify data was stored correctly
      const heartbeats = dbState.findDocuments('heartbeats');
      expect(heartbeats).toHaveLength(1);
      expect(heartbeats[0]).toMatchObject({
        serviceId: 'mech-queue',
        status: 'healthy',
        metrics: heartbeatData.metrics,
      });

      const tracking = dbState.findDocuments('heartbeat_tracking');
      expect(tracking).toHaveLength(1);
      expect(tracking[0]).toMatchObject({
        serviceId: 'mech-queue',
        status: 'active',
        totalHeartbeats: 1,
        missedHeartbeats: 0,
      });

      // Verify caching
      const cachedData = await mockHeartbeatCache.get('heartbeat:mech-queue');
      expect(cachedData).toBeTruthy();
      
      const parsedCache = JSON.parse(cachedData!);
      expect(parsedCache).toMatchObject({
        status: 'healthy',
        metrics: heartbeatData.metrics,
      });
    });

    it('should reject invalid heartbeat tokens', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'mech-queue',
        token: 'invalid-token',
      });

      const request = new Request('https://monitor.mech.is/api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(heartbeatData),
      });

      const response = await monitorWorker.fetch(request, env);
      expect(response.status).toBe(400);

      const result = await response.json();
      expect(result.success).toBe(false);
      expect(result.message).toContain('Invalid authentication token');

      // No data should be stored
      const heartbeats = dbState.findDocuments('heartbeats');
      expect(heartbeats).toHaveLength(0);
    });

    it('should handle heartbeat with threshold violations', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'mech-queue',
        token: 'queue-service-token',
        metrics: {
          ...createValidHeartbeatRequest().metrics,
          cpu: 95, // Above threshold
          errorRate: 15, // Above threshold
        },
      });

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

      const request = new Request('https://monitor.mech.is/api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(heartbeatData),
      });

      const response = await monitorWorker.fetch(request, env);
      expect(response.status).toBe(200);

      await flushPromises();

      // Should create incident for threshold violations
      const incidents = dbState.findDocuments('incidents');
      expect(incidents).toHaveLength(1);
      expect(incidents[0]).toMatchObject({
        serviceId: 'mech-queue',
        incidentType: 'heartbeat_timeout',
        errorDetails: expect.objectContaining({
          message: expect.stringMatching(/(CPU usage critical|Error rate.*exceeds threshold)/),
        }),
      });
    });
  });

  describe('Service Status API Workflow', () => {
    beforeEach(() => {
      // Add test data
      const healthCheck = {
        serviceId: 'mech-queue',
        status: 'healthy',
        responseTime: 150,
        timestamp: new Date(),
        checkType: 'active',
      };
      
      const heartbeatTracking = {
        serviceId: 'mech-queue',
        status: 'active',
        lastHeartbeat: new Date(),
        uptimePercentage: 99.5,
        totalHeartbeats: 200,
        missedHeartbeats: 1,
      };

      dbState.addDocument('health_checks', healthCheck);
      dbState.addDocument('heartbeat_tracking', heartbeatTracking);
    });

    it('should return complete service status', async () => {
      const request = new Request('https://monitor.mech.is/api/services/mech-queue/status');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const status = await response.json();
      expect(status).toMatchObject({
        serviceId: 'mech-queue',
        serviceName: 'Queue Service',
        overallStatus: 'healthy',
        healthCheckStatus: 'healthy',
        heartbeatStatus: 'active',
        responseTime: 150,
        uptimePercentage: 99.5,
        hasIncident: false,
        incident: null,
      });
    });

    it('should cache service status', async () => {
      const request1 = new Request('https://monitor.mech.is/api/services/mech-queue/status');
      const response1 = await monitorWorker.fetch(request1, env);
      expect(response1.status).toBe(200);

      // Second request should use cache
      const request2 = new Request('https://monitor.mech.is/api/services/mech-queue/status');
      const response2 = await monitorWorker.fetch(request2, env);
      expect(response2.status).toBe(200);
      expect(response2.headers.get('X-Cache')).toBe('HIT');

      // Verify cache contains correct data
      const cachedData = await mockStatusCache.get('status:mech-queue');
      expect(cachedData).toBeTruthy();
      
      const parsedCache = JSON.parse(cachedData!);
      expect(parsedCache.serviceId).toBe('mech-queue');
    });

    it('should include incident information when present', async () => {
      const incident = {
        serviceId: 'mech-queue',
        incidentType: 'health_check_failure',
        status: 'open',
        severity: 'major',
        detectedAt: new Date(),
      };
      dbState.addDocument('incidents', incident);

      const request = new Request('https://monitor.mech.is/api/services/mech-queue/status');
      const response = await monitorWorker.fetch(request, env);

      const status = await response.json();
      expect(status.hasIncident).toBe(true);
      expect(status.incident).toMatchObject({
        type: 'health_check_failure',
        severity: 'major',
      });
    });
  });

  describe('Services List API Workflow', () => {
    beforeEach(() => {
      // Add test data for multiple services
      const healthChecks = [
        {
          serviceId: 'mech-queue',
          status: 'healthy',
          responseTime: 120,
          timestamp: new Date(),
        },
        {
          serviceId: 'mech-llm',
          status: 'degraded',
          responseTime: 2500,
          timestamp: new Date(),
        },
      ];

      const trackings = [
        {
          serviceId: 'mech-queue',
          status: 'active',
          lastHeartbeat: new Date(),
        },
        {
          serviceId: 'mech-llm',
          status: 'delayed',
          lastHeartbeat: new Date(Date.now() - 180000), // 3 minutes ago
        },
      ];

      healthChecks.forEach(hc => dbState.addDocument('health_checks', hc));
      trackings.forEach(t => dbState.addDocument('heartbeat_tracking', t));
    });

    it('should return all services with their status', async () => {
      const request = new Request('https://monitor.mech.is/api/services');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const services = await response.json();
      expect(services).toHaveLength(2);

      const queueService = services.find((s: any) => s.serviceId === 'mech-queue');
      const llmService = services.find((s: any) => s.serviceId === 'mech-llm');

      expect(queueService).toMatchObject({
        serviceId: 'mech-queue',
        serviceName: 'Queue Service',
        monitoringMode: 'hybrid',
        overallStatus: 'healthy',
        healthCheckStatus: 'healthy',
        heartbeatStatus: 'active',
      });

      expect(llmService).toMatchObject({
        serviceId: 'mech-llm',
        serviceName: 'LLM Service',
        monitoringMode: 'passive',
        overallStatus: 'degraded', // For passive mode, uses heartbeat status
        heartbeatStatus: 'delayed',
      });
    });
  });

  describe('Issue Reporting API Workflow', () => {
    it('should create and retrieve reported issues', async () => {
      const issueData = createReportedIssue({
        title: 'Queue service slow response times',
        description: 'Users are experiencing delays when submitting jobs',
        severity: 'major',
        serviceId: 'mech-queue',
      });

      // Create issue
      const createRequest = new Request('https://monitor.mech.is/api/issues', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(issueData),
      });

      const createResponse = await monitorWorker.fetch(createRequest, env);
      expect(createResponse.status).toBe(200);

      const createResult = await createResponse.json();
      expect(createResult.success).toBe(true);

      // Verify issue was stored
      const issues = dbState.findDocuments('reported_issues');
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({
        title: issueData.title,
        description: issueData.description,
        severity: 'major',
        status: 'new',
      });

      // Retrieve issues
      const getRequest = new Request('https://monitor.mech.is/api/issues');
      const getResponse = await monitorWorker.fetch(getRequest, env);
      expect(getResponse.status).toBe(200);

      const retrievedIssues = await getResponse.json();
      expect(retrievedIssues).toHaveLength(1);
      expect(retrievedIssues[0]).toMatchObject({
        title: issueData.title,
        severity: 'major',
      });
    });

    it('should filter issues by status and service', async () => {
      // Create multiple issues
      const issues = [
        createReportedIssue({ title: 'Issue 1', status: 'new', serviceId: 'mech-queue' }),
        createReportedIssue({ title: 'Issue 2', status: 'resolved', serviceId: 'mech-queue' }),
        createReportedIssue({ title: 'Issue 3', status: 'new', serviceId: 'mech-llm' }),
      ];

      for (const issue of issues) {
        const request = new Request('https://monitor.mech.is/api/issues', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(issue),
        });
        await monitorWorker.fetch(request, env);
      }

      // Filter by status
      const statusRequest = new Request('https://monitor.mech.is/api/issues?status=new');
      const statusResponse = await monitorWorker.fetch(statusRequest, env);
      const statusIssues = await statusResponse.json();
      expect(statusIssues).toHaveLength(2);
      expect(statusIssues.every((issue: any) => issue.status === 'new')).toBe(true);

      // Filter by service
      const serviceRequest = new Request('https://monitor.mech.is/api/issues?serviceId=mech-queue');
      const serviceResponse = await monitorWorker.fetch(serviceRequest, env);
      const serviceIssues = await serviceResponse.json();
      expect(serviceIssues).toHaveLength(2);
      expect(serviceIssues.every((issue: any) => issue.serviceId === 'mech-queue')).toBe(true);

      // Filter by both
      const bothRequest = new Request('https://monitor.mech.is/api/issues?status=new&serviceId=mech-queue');
      const bothResponse = await monitorWorker.fetch(bothRequest, env);
      const bothIssues = await bothResponse.json();
      expect(bothIssues).toHaveLength(1);
      expect(bothIssues[0].title).toBe('Issue 1');
    });
  });

  describe('Dashboard API Workflow', () => {
    beforeEach(() => {
      // Add comprehensive test data
      const healthChecks = [
        { serviceId: 'mech-queue', status: 'healthy', timestamp: new Date() },
        { serviceId: 'mech-llm', status: 'degraded', timestamp: new Date() },
      ];

      const trackings = [
        { serviceId: 'mech-queue', status: 'active', lastHeartbeat: new Date() },
        { serviceId: 'mech-llm', status: 'delayed', lastHeartbeat: new Date() },
      ];

      const incidents = [
        {
          serviceId: 'mech-llm',
          status: 'open',
          incidentType: 'health_check_failure',
          detectedAt: new Date(),
        },
      ];

      healthChecks.forEach(hc => dbState.addDocument('health_checks', hc));
      trackings.forEach(t => dbState.addDocument('heartbeat_tracking', t));
      incidents.forEach(i => dbState.addDocument('incidents', i));
    });

    it('should return comprehensive dashboard data', async () => {
      const request = new Request('https://monitor.mech.is/api/dashboard');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const dashboard = await response.json();
      expect(dashboard).toMatchObject({
        totalServices: 2,
        healthyServices: 1, // mech-queue is healthy
        degradedServices: 1, // mech-llm is degraded (passive mode uses heartbeat status)
        unhealthyServices: 0,
        activeIncidents: 1,
        resolvedIncidentsToday: 0,
        services: expect.arrayContaining([
          expect.objectContaining({
            serviceId: 'mech-queue',
            serviceName: 'Queue Service',
            overallStatus: 'healthy',
          }),
          expect.objectContaining({
            serviceId: 'mech-llm',
            serviceName: 'LLM Service',
            overallStatus: 'degraded',
          }),
        ]),
      });
    });
  });

  describe('Service History API Workflow', () => {
    beforeEach(() => {
      // Add historical data
      const healthChecks = Array.from({ length: 20 }, (_, i) => ({
        serviceId: 'mech-queue',
        status: i < 18 ? 'healthy' : 'unhealthy',
        responseTime: 100 + i * 5,
        timestamp: new Date(Date.now() - i * 60000), // Every minute
      }));

      const heartbeats = Array.from({ length: 15 }, (_, i) => ({
        serviceId: 'mech-queue',
        status: 'healthy',
        receivedAt: new Date(Date.now() - i * 30000), // Every 30 seconds
        metrics: {
          cpu: 20 + i,
          memory: { percentage: 30 + i },
        },
      }));

      healthChecks.forEach(hc => dbState.addDocument('health_checks', hc));
      heartbeats.forEach(hb => dbState.addDocument('heartbeats', hb));
    });

    it('should return service history with correct ordering', async () => {
      const request = new Request('https://monitor.mech.is/api/services/mech-queue/history?limit=10');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const history = await response.json();
      expect(history).toHaveProperty('healthChecks');
      expect(history).toHaveProperty('heartbeats');

      expect(history.healthChecks).toHaveLength(10);
      expect(history.heartbeats).toHaveLength(10);

      // Should be ordered by timestamp desc (most recent first)
      const healthChecks = history.healthChecks;
      for (let i = 1; i < healthChecks.length; i++) {
        const prevTime = new Date(healthChecks[i - 1].timestamp).getTime();
        const currentTime = new Date(healthChecks[i].timestamp).getTime();
        expect(prevTime).toBeGreaterThanOrEqual(currentTime);
      }
    });

    it('should include recent failure data', async () => {
      const request = new Request('https://monitor.mech.is/api/services/mech-queue/history?limit=5');
      const response = await monitorWorker.fetch(request, env);

      const history = await response.json();
      
      // Should include the recent unhealthy checks
      const unhealthyChecks = history.healthChecks.filter((hc: any) => hc.status === 'unhealthy');
      expect(unhealthyChecks.length).toBeGreaterThan(0);
    });
  });
});
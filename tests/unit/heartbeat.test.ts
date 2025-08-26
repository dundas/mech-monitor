import { HeartbeatProcessor } from '../../src/lib/heartbeat';
import { MongoDBClient } from '../../src/lib/mongodb';
import { HeartbeatRequest, ServiceConfig, HeartbeatTracking, Incident } from '../../src/types';
import {
  createMockEnv,
  createMockServiceConfig,
  createMockHeartbeatTracking,
  createMockIncident,
  MockKVNamespace,
} from '../utils/mocks';
import { 
  createValidHeartbeatRequest, 
  THRESHOLD_VIOLATIONS,
  SCENARIOS 
} from '../utils/fixtures';
import { addMinutes, addSeconds } from '../utils/helpers';

// Mock the service configuration functions
jest.mock('../../src/config/services', () => ({
  validateHeartbeatToken: jest.fn(),
  getServiceConfig: jest.fn(),
}));

// Mock the Slack integration
jest.mock('../../src/lib/slack', () => ({
  SlackIntegration: jest.fn().mockImplementation(() => ({
    sendIncidentAlert: jest.fn().mockResolvedValue(true),
  })),
}));

describe('HeartbeatProcessor', () => {
  let heartbeatProcessor: HeartbeatProcessor;
  let mockMongoDB: jest.Mocked<MongoDBClient>;
  let mockKV: MockKVNamespace;
  let env: any;

  beforeEach(() => {
    env = createMockEnv();
    mockKV = new MockKVNamespace();
    env.HEARTBEAT_CACHE = mockKV;

    mockMongoDB = {
      saveHeartbeat: jest.fn().mockResolvedValue({}),
      getHeartbeatTracking: jest.fn().mockResolvedValue(null),
      updateHeartbeatTracking: jest.fn().mockResolvedValue({}),
      getAllServiceConfigs: jest.fn().mockResolvedValue([]),
      getServiceConfig: jest.fn().mockResolvedValue(null),
      getOpenIncident: jest.fn().mockResolvedValue(null),
      createIncident: jest.fn().mockResolvedValue({}),
      updateIncident: jest.fn().mockResolvedValue({}),
    } as any;

    heartbeatProcessor = new HeartbeatProcessor(mockMongoDB, env);

    // Setup default mocks
    const { validateHeartbeatToken, getServiceConfig } = require('../../src/config/services');
    validateHeartbeatToken.mockReturnValue(true);
    getServiceConfig.mockReturnValue(createMockServiceConfig());
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('processHeartbeat', () => {
    let heartbeatRequest: HeartbeatRequest;

    beforeEach(() => {
      heartbeatRequest = createValidHeartbeatRequest();
    });

    it('should process valid heartbeat successfully', async () => {
      const result = await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(result).toEqual({
        success: true,
        message: 'Heartbeat received',
      });

      expect(mockMongoDB.saveHeartbeat).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: heartbeatRequest.serviceId,
          status: heartbeatRequest.status,
          metrics: heartbeatRequest.metrics,
          version: heartbeatRequest.version,
          hostname: heartbeatRequest.hostname,
          metadata: heartbeatRequest.metadata,
          latency: expect.any(Number),
          timestamp: expect.any(Date),
          receivedAt: expect.any(Date),
        })
      );

      expect(mockMongoDB.updateHeartbeatTracking).toHaveBeenCalled();
    });

    it('should reject invalid authentication token', async () => {
      const { validateHeartbeatToken } = require('../../src/config/services');
      validateHeartbeatToken.mockReturnValue(false);

      const result = await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(result).toEqual({
        success: false,
        message: 'Invalid authentication token',
      });

      expect(mockMongoDB.saveHeartbeat).not.toHaveBeenCalled();
    });

    it('should reject future timestamps (clock skew protection)', async () => {
      heartbeatRequest.timestamp = new Date(Date.now() + 60000).toISOString(); // 1 minute in future

      const result = await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(result).toEqual({
        success: false,
        message: 'Invalid timestamp (future)',
      });
    });

    it('should accept timestamps within reasonable clock skew', async () => {
      heartbeatRequest.timestamp = new Date(Date.now() + 15000).toISOString(); // 15 seconds in future

      const result = await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(result.success).toBe(true);
    });

    it('should calculate latency correctly', async () => {
      const pastTime = new Date(Date.now() - 5000); // 5 seconds ago
      heartbeatRequest.timestamp = pastTime.toISOString();

      await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      const savedHeartbeat = mockMongoDB.saveHeartbeat.mock.calls[0][0];
      expect(savedHeartbeat.latency).toBeGreaterThanOrEqual(5000);
      expect(savedHeartbeat.latency).toBeLessThan(6000); // Allow for test execution time
    });

    it('should handle negative latency (future timestamp)', async () => {
      heartbeatRequest.timestamp = new Date(Date.now() + 5000).toISOString(); // 5 seconds in future

      await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      const savedHeartbeat = mockMongoDB.saveHeartbeat.mock.calls[0][0];
      expect(savedHeartbeat.latency).toBe(0); // Should clamp to 0
    });

    it('should cache heartbeat data in KV store', async () => {
      await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      const cachedData = await mockKV.get(`heartbeat:${heartbeatRequest.serviceId}`);
      expect(cachedData).toBeTruthy();
      
      const parsed = JSON.parse(cachedData!);
      expect(parsed).toMatchObject({
        status: heartbeatRequest.status,
        metrics: heartbeatRequest.metrics,
        lastHeartbeat: expect.any(String),
      });
    });

    it('should work without KV cache', async () => {
      env.HEARTBEAT_CACHE = undefined;

      const result = await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(result.success).toBe(true);
      // Should not throw error
    });

    it('should handle database save errors', async () => {
      mockMongoDB.saveHeartbeat.mockRejectedValue(new Error('Database error'));

      const result = await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(result).toEqual({
        success: false,
        message: 'Internal error processing heartbeat',
      });
    });

    it('should check thresholds after processing', async () => {
      const spy = jest.spyOn(heartbeatProcessor as any, 'checkThresholds');
      
      await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(spy).toHaveBeenCalledWith(heartbeatRequest);
    });

    it('should handle unhealthy heartbeat status', async () => {
      const spy = jest.spyOn(heartbeatProcessor as any, 'handleUnhealthyHeartbeat');
      heartbeatRequest.status = 'unhealthy';

      await heartbeatProcessor.processHeartbeat(heartbeatRequest);

      expect(spy).toHaveBeenCalledWith(heartbeatRequest);
    });
  });

  describe('updateHeartbeatTracking', () => {
    let heartbeat: any;
    let existingTracking: HeartbeatTracking;

    beforeEach(() => {
      heartbeat = {
        serviceId: 'test-service',
        receivedAt: new Date(),
        latency: 100,
        version: '1.2.0',
        hostname: 'host-01',
      };

      existingTracking = createMockHeartbeatTracking({
        serviceId: 'test-service',
        totalHeartbeats: 50,
        totalMissed: 5,
        averageLatency: 80,
        status: 'delayed',
        statusChangedAt: new Date(Date.now() - 60000),
      });
    });

    it('should create new tracking for first heartbeat', async () => {
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(null);

      await heartbeatProcessor['updateHeartbeatTracking']('test-service', heartbeat);

      expect(mockMongoDB.updateHeartbeatTracking).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: 'test-service',
          lastHeartbeat: heartbeat.receivedAt,
          missedHeartbeats: 0,
          totalHeartbeats: 1,
          totalMissed: 0,
          status: 'active',
          averageLatency: 100,
          uptimePercentage: 100,
          metadata: {
            lastKnownVersion: '1.2.0',
            lastKnownHost: 'host-01',
            recentErrors: [],
          },
        })
      );
    });

    it('should update existing tracking correctly', async () => {
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(existingTracking);

      await heartbeatProcessor['updateHeartbeatTracking']('test-service', heartbeat);

      expect(mockMongoDB.updateHeartbeatTracking).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: 'test-service',
          lastHeartbeat: heartbeat.receivedAt,
          missedHeartbeats: 0, // Reset on successful heartbeat
          totalHeartbeats: 51, // Incremented
          totalMissed: 5, // Unchanged
          status: 'active',
          statusChangedAt: expect.any(Date), // Changed because status changed
          averageLatency: expect.any(Number), // Calculated
          uptimePercentage: expect.any(Number), // Calculated
        })
      );
    });

    it('should preserve statusChangedAt when status unchanged', async () => {
      existingTracking.status = 'active';
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(existingTracking);

      await heartbeatProcessor['updateHeartbeatTracking']('test-service', heartbeat);

      const updateCall = mockMongoDB.updateHeartbeatTracking.mock.calls[0][0];
      expect(updateCall.statusChangedAt).toBe(existingTracking.statusChangedAt);
    });

    it('should calculate average latency correctly', async () => {
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(existingTracking);

      await heartbeatProcessor['updateHeartbeatTracking']('test-service', heartbeat);

      const updateCall = mockMongoDB.updateHeartbeatTracking.mock.calls[0][0];
      // ((80 * 50) + 100) / 51 = ~82.35
      expect(updateCall.averageLatency).toBeCloseTo(82.35, 2);
    });

    it('should calculate uptime percentage correctly', async () => {
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(existingTracking);

      await heartbeatProcessor['updateHeartbeatTracking']('test-service', heartbeat);

      const updateCall = mockMongoDB.updateHeartbeatTracking.mock.calls[0][0];
      // (51 - 5) / 51 = ~90.2%
      expect(updateCall.uptimePercentage).toBeCloseTo(90.2, 1);
    });
  });

  describe('checkThresholds', () => {
    let serviceConfig: ServiceConfig;

    beforeEach(() => {
      serviceConfig = createMockServiceConfig({
        alertThresholds: {
          responseTime: 2000,
          errorRate: 5,
          heartbeatMissCount: 3,
        },
      });

      const { getServiceConfig } = require('../../src/config/services');
      getServiceConfig.mockReturnValue(serviceConfig);
    });

    it('should not create incident for normal metrics', async () => {
      const normalRequest = createValidHeartbeatRequest();

      await heartbeatProcessor['checkThresholds'](normalRequest);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
    });

    it('should detect high error rate threshold violation', async () => {
      const highErrorRequest = THRESHOLD_VIOLATIONS.highErrorRate;

      await heartbeatProcessor['checkThresholds'](highErrorRequest);

      expect(mockMongoDB.createIncident).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: highErrorRequest.serviceId,
          incidentType: 'heartbeat_timeout',
          errorDetails: expect.objectContaining({
            message: expect.stringContaining('Error rate 15% exceeds threshold 5%'),
            diagnostics: expect.objectContaining({
              violations: expect.arrayContaining([
                expect.stringContaining('Error rate')
              ]),
            }),
          }),
        })
      );
    });

    it('should detect high response time threshold violation', async () => {
      const slowRequest = THRESHOLD_VIOLATIONS.slowResponse;

      await heartbeatProcessor['checkThresholds'](slowRequest);

      expect(mockMongoDB.createIncident).toHaveBeenCalledWith(
        expect.objectContaining({
          errorDetails: expect.objectContaining({
            message: expect.stringContaining('Response time 3000ms exceeds threshold 2000ms'),
          }),
        })
      );
    });

    it('should detect critical memory usage', async () => {
      const highMemoryRequest = THRESHOLD_VIOLATIONS.highMemory;

      await heartbeatProcessor['checkThresholds'](highMemoryRequest);

      expect(mockMongoDB.createIncident).toHaveBeenCalledWith(
        expect.objectContaining({
          errorDetails: expect.objectContaining({
            message: expect.stringContaining('Memory usage critical: 95%'),
          }),
        })
      );
    });

    it('should detect critical CPU usage', async () => {
      const highCpuRequest = THRESHOLD_VIOLATIONS.highCpu;

      await heartbeatProcessor['checkThresholds'](highCpuRequest);

      expect(mockMongoDB.createIncident).toHaveBeenCalledWith(
        expect.objectContaining({
          errorDetails: expect.objectContaining({
            message: expect.stringContaining('CPU usage critical: 95%'),
          }),
        })
      );
    });

    it('should detect multiple threshold violations', async () => {
      const multiViolationRequest = {
        ...createValidHeartbeatRequest(),
        metrics: {
          ...createValidHeartbeatRequest().metrics,
          cpu: 95,
          memory: { ...createValidHeartbeatRequest().metrics.memory, percentage: 95 },
          errorRate: 15,
        },
      };

      await heartbeatProcessor['checkThresholds'](multiViolationRequest);

      const incident = mockMongoDB.createIncident.mock.calls[0][0];
      expect(incident.errorDetails.message).toContain('Error rate');
      expect(incident.errorDetails.message).toContain('Memory usage critical');
      expect(incident.errorDetails.message).toContain('CPU usage critical');
    });

    it('should not create duplicate incidents', async () => {
      const existingIncident = createMockIncident();
      mockMongoDB.getOpenIncident.mockResolvedValue(existingIncident);

      const highErrorRequest = THRESHOLD_VIOLATIONS.highErrorRate;

      await heartbeatProcessor['checkThresholds'](highErrorRequest);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
    });

    it('should handle missing service config gracefully', async () => {
      const { getServiceConfig } = require('../../src/config/services');
      getServiceConfig.mockReturnValue(null);

      const normalRequest = createValidHeartbeatRequest();

      await heartbeatProcessor['checkThresholds'](normalRequest);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
    });
  });

  describe('handleUnhealthyHeartbeat', () => {
    it('should create incident for unhealthy heartbeat', async () => {
      const unhealthyRequest = {
        ...createValidHeartbeatRequest(),
        status: 'unhealthy' as const,
      };

      await heartbeatProcessor['handleUnhealthyHeartbeat'](unhealthyRequest);

      expect(mockMongoDB.createIncident).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: unhealthyRequest.serviceId,
          incidentType: 'heartbeat_timeout',
          status: 'open',
          severity: 'critical',
          detectedBy: 'heartbeat_monitor',
          errorDetails: expect.objectContaining({
            message: 'Service reported unhealthy status via heartbeat',
            diagnostics: expect.objectContaining({
              metrics: unhealthyRequest.metrics,
              metadata: unhealthyRequest.metadata,
            }),
          }),
        })
      );
    });

    it('should create major incident for degraded status', async () => {
      const degradedRequest = {
        ...createValidHeartbeatRequest(),
        status: 'degraded' as const,
      };

      await heartbeatProcessor['handleUnhealthyHeartbeat'](degradedRequest);

      const incident = mockMongoDB.createIncident.mock.calls[0][0];
      expect(incident.severity).toBe('major');
    });

    it('should not create duplicate incidents', async () => {
      const existingIncident = createMockIncident();
      mockMongoDB.getOpenIncident.mockResolvedValue(existingIncident);

      const unhealthyRequest = {
        ...createValidHeartbeatRequest(),
        status: 'unhealthy' as const,
      };

      await heartbeatProcessor['handleUnhealthyHeartbeat'](unhealthyRequest);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
    });
  });

  describe('checkMissingHeartbeats', () => {
    let services: ServiceConfig[];

    beforeEach(() => {
      services = [
        createMockServiceConfig({
          serviceId: 'service-1',
          isActive: true,
          heartbeatEnabled: true,
        }),
        createMockServiceConfig({
          serviceId: 'service-2',
          isActive: true,
          heartbeatEnabled: false,
        }),
        createMockServiceConfig({
          serviceId: 'service-3',
          isActive: false,
          heartbeatEnabled: true,
        }),
      ];

      mockMongoDB.getAllServiceConfigs.mockResolvedValue(services);
    });

    it('should only check active services with heartbeat enabled', async () => {
      const spy = jest.spyOn(heartbeatProcessor as any, 'checkServiceHeartbeat');

      await heartbeatProcessor.checkMissingHeartbeats();

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith('service-1');
    });

    it('should handle multiple services', async () => {
      // Make all services active and heartbeat-enabled
      services.forEach(s => {
        s.isActive = true;
        s.heartbeatEnabled = true;
      });

      const spy = jest.spyOn(heartbeatProcessor as any, 'checkServiceHeartbeat');

      await heartbeatProcessor.checkMissingHeartbeats();

      expect(spy).toHaveBeenCalledTimes(3);
    });
  });

  describe('checkServiceHeartbeat', () => {
    let serviceConfig: ServiceConfig;

    beforeEach(() => {
      serviceConfig = createMockServiceConfig({
        serviceId: 'test-service',
        heartbeatEnabled: true,
        heartbeatTimeout: 120, // 2 minutes
        alertThresholds: {
          responseTime: 2000,
          errorRate: 5,
          heartbeatMissCount: 3,
        },
      });

      const { getServiceConfig } = require('../../src/config/services');
      getServiceConfig.mockReturnValue(serviceConfig);
    });

    it('should create missing heartbeat incident for new service', async () => {
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(null);
      const spy = jest.spyOn(heartbeatProcessor as any, 'createMissingHeartbeatIncident');

      await heartbeatProcessor['checkServiceHeartbeat']('test-service');

      expect(spy).toHaveBeenCalledWith('test-service', 0);
    });

    it('should detect heartbeat timeout', async () => {
      const oldTracking = createMockHeartbeatTracking({
        serviceId: 'test-service',
        lastHeartbeat: addMinutes(new Date(), -5), // 5 minutes ago
        missedHeartbeats: 2,
        totalMissed: 10,
      });

      mockMongoDB.getHeartbeatTracking.mockResolvedValue(oldTracking);
      const spy = jest.spyOn(heartbeatProcessor as any, 'createMissingHeartbeatIncident');

      await heartbeatProcessor['checkServiceHeartbeat']('test-service');

      expect(mockMongoDB.updateHeartbeatTracking).toHaveBeenCalledWith(
        expect.objectContaining({
          missedHeartbeats: 3,
          totalMissed: 11,
          status: 'missing', // Exceeds threshold of 3
          statusChangedAt: expect.any(Date),
        })
      );

      expect(spy).toHaveBeenCalledWith('test-service', 3);
    });

    it('should set status to delayed when below threshold', async () => {
      const oldTracking = createMockHeartbeatTracking({
        serviceId: 'test-service',
        lastHeartbeat: addMinutes(new Date(), -3), // 3 minutes ago
        missedHeartbeats: 0,
        status: 'active',
        statusChangedAt: new Date(Date.now() - 60000),
      });

      mockMongoDB.getHeartbeatTracking.mockResolvedValue(oldTracking);

      await heartbeatProcessor['checkServiceHeartbeat']('test-service');

      expect(mockMongoDB.updateHeartbeatTracking).toHaveBeenCalledWith(
        expect.objectContaining({
          missedHeartbeats: 1,
          status: 'delayed', // Below threshold of 3
          statusChangedAt: expect.any(Date), // Changed from active
        })
      );
    });

    it('should not update tracking for recent heartbeats', async () => {
      const recentTracking = createMockHeartbeatTracking({
        serviceId: 'test-service',
        lastHeartbeat: addSeconds(new Date(), -30), // 30 seconds ago
      });

      mockMongoDB.getHeartbeatTracking.mockResolvedValue(recentTracking);

      await heartbeatProcessor['checkServiceHeartbeat']('test-service');

      expect(mockMongoDB.updateHeartbeatTracking).not.toHaveBeenCalled();
    });

    it('should handle disabled heartbeat services', async () => {
      const { getServiceConfig } = require('../../src/config/services');
      getServiceConfig.mockReturnValue({
        ...serviceConfig,
        heartbeatEnabled: false,
      });

      await heartbeatProcessor['checkServiceHeartbeat']('test-service');

      expect(mockMongoDB.getHeartbeatTracking).not.toHaveBeenCalled();
    });

    it('should handle missing service config', async () => {
      const { getServiceConfig } = require('../../src/config/services');
      getServiceConfig.mockReturnValue(null);

      await heartbeatProcessor['checkServiceHeartbeat']('test-service');

      expect(mockMongoDB.getHeartbeatTracking).not.toHaveBeenCalled();
    });
  });

  describe('createMissingHeartbeatIncident', () => {
    let serviceConfig: ServiceConfig;

    beforeEach(() => {
      serviceConfig = createMockServiceConfig();
      mockMongoDB.getServiceConfig.mockResolvedValue(serviceConfig);
    });

    it('should create missing heartbeat incident', async () => {
      const tracking = createMockHeartbeatTracking({
        lastHeartbeat: addMinutes(new Date(), -10),
      });
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(tracking);

      await heartbeatProcessor['createMissingHeartbeatIncident']('test-service', 5);

      expect(mockMongoDB.createIncident).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: 'test-service',
          incidentType: 'heartbeat_timeout',
          status: 'open',
          severity: 'critical',
          detectedBy: 'heartbeat_monitor',
          errorDetails: expect.objectContaining({
            message: 'Service has not sent heartbeat for 5 intervals',
            missedHeartbeats: 5,
            lastHeartbeat: tracking.lastHeartbeat,
          }),
        })
      );
    });

    it('should send Slack notification', async () => {
      const { SlackIntegration } = await import('../../src/lib/slack');
      const mockSlack = new SlackIntegration(env, mockMongoDB);

      await heartbeatProcessor['createMissingHeartbeatIncident']('test-service', 3);

      expect(SlackIntegration).toHaveBeenCalledWith(env, mockMongoDB);
      expect(mockSlack.sendIncidentAlert).toHaveBeenCalled();
    });

    it('should not create duplicate incidents', async () => {
      const existingIncident = createMockIncident();
      mockMongoDB.getOpenIncident.mockResolvedValue(existingIncident);

      await heartbeatProcessor['createMissingHeartbeatIncident']('test-service', 3);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
    });

    it('should handle missing service config', async () => {
      mockMongoDB.getServiceConfig.mockResolvedValue(null);

      await heartbeatProcessor['createMissingHeartbeatIncident']('test-service', 3);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
    });
  });
});
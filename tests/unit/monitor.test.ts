import { Router } from 'itty-router';
import { MongoDBClient } from '../../src/lib/mongodb';
import { HealthChecker } from '../../src/lib/health-check';
import { HeartbeatProcessor } from '../../src/lib/heartbeat';
import { Env } from '../../src/workers/monitor';
import {
  createMockEnv,
  createMockServiceConfig,
  createMockHealthCheck,
  createMockHeartbeatTracking,
  createMockIncident,
  MockKVNamespace,
} from '../utils/mocks';
import { createValidHeartbeatRequest, createReportedIssue } from '../utils/fixtures';

// Mock all dependencies
jest.mock('../../src/lib/mongodb');
jest.mock('../../src/lib/health-check');  
jest.mock('../../src/lib/heartbeat');
jest.mock('../../src/lib/github');

// Mock the service config functions
jest.mock('../../src/config/services', () => ({
  getServiceConfig: jest.fn(),
  getActiveServices: jest.fn(),
}));

// We need to import and use the actual monitor module
let monitorWorker: any;

describe('Monitor API Endpoints', () => {
  let env: Env;
  let mockMongoDB: jest.Mocked<MongoDBClient>;
  let mockHealthChecker: jest.Mocked<HealthChecker>;
  let mockHeartbeatProcessor: jest.Mocked<HeartbeatProcessor>;
  let mockStatusCache: MockKVNamespace;

  beforeEach(async () => {
    // Create mock environment
    mockStatusCache = new MockKVNamespace();
    env = {
      ...createMockEnv(),
      STATUS_CACHE: mockStatusCache,
    } as Env;

    // Setup MongoDB mock
    mockMongoDB = {
      getServiceConfig: jest.fn(),
      getAllServiceConfigs: jest.fn(),
      getRecentHealthChecks: jest.fn(),
      getHeartbeatTracking: jest.fn(),
      getOpenIncident: jest.fn(),
      getRecentHeartbeats: jest.fn(),
      createReportedIssue: jest.fn(),
      getReportedIssues: jest.fn(),
      getRecentIncidents: jest.fn(),
      getDashboardMetrics: jest.fn(),
    } as any;

    // Setup HealthChecker mock
    mockHealthChecker = {
      performScheduledChecks: jest.fn(),
    } as any;

    // Setup HeartbeatProcessor mock
    mockHeartbeatProcessor = {
      processHeartbeat: jest.fn(),
      checkMissingHeartbeats: jest.fn(),
    } as any;

    // Mock constructors
    (MongoDBClient as jest.Mock).mockImplementation(() => mockMongoDB);
    (HealthChecker as jest.Mock).mockImplementation(() => mockHealthChecker);
    (HeartbeatProcessor as jest.Mock).mockImplementation(() => mockHeartbeatProcessor);

    // Import the monitor module after mocks are set up
    monitorWorker = (await import('../../src/workers/monitor')).default;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /health', () => {
    it('should return healthy status', async () => {
      const request = new Request('https://monitor.mech.is/health');
      const response = await monitorWorker.fetch(request, env);
      
      expect(response.status).toBe(200);
      
      const body = await response.json();
      expect(body).toMatchObject({
        status: 'healthy',
        service: 'mech-monitor',
        timestamp: expect.any(String),
      });
    });
  });

  describe('POST /api/heartbeat', () => {
    it('should process valid heartbeat', async () => {
      const heartbeatData = createValidHeartbeatRequest();
      mockHeartbeatProcessor.processHeartbeat.mockResolvedValue({
        success: true,
        message: 'Heartbeat received'
      });

      const request = new Request('https://monitor.mech.is/api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(heartbeatData)
      });

      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockHeartbeatProcessor.processHeartbeat).toHaveBeenCalledWith(heartbeatData);

      const body = await response.json();
      expect(body).toEqual({
        success: true,
        message: 'Heartbeat received'
      });
    });

    it('should return 400 for invalid heartbeat data', async () => {
      mockHeartbeatProcessor.processHeartbeat.mockResolvedValue({
        success: false,
        message: 'Invalid authentication token'
      });

      const invalidData = { invalid: 'data' };
      const request = new Request('https://monitor.mech.is/api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(invalidData)
      });

      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(400);

      const body = await response.json();
      expect(body).toEqual({
        success: false,
        message: 'Invalid authentication token'
      });
    });

    it('should handle JSON parsing errors', async () => {
      const request = new Request('https://monitor.mech.is/api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'invalid json'
      });

      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(400);

      const body = await response.json();
      expect(body).toHaveProperty('error', 'Invalid request');
    });
  });

  describe('GET /api/services/:serviceId/status', () => {
    const serviceId = 'mech-queue';

    beforeEach(() => {
      const service = createMockServiceConfig({ serviceId });
      mockMongoDB.getServiceConfig.mockResolvedValue(service);
    });

    it('should return service status', async () => {
      const healthCheck = createMockHealthCheck({ serviceId, status: 'healthy' });
      const tracking = createMockHeartbeatTracking({ serviceId, status: 'active' });

      mockMongoDB.getRecentHealthChecks.mockResolvedValue([healthCheck]);
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(tracking);
      mockMongoDB.getOpenIncident.mockResolvedValue(null);

      const request = new Request(`https://monitor.mech.is/api/services/${serviceId}/status`);
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body).toMatchObject({
        serviceId,
        serviceName: 'Test Service',
        overallStatus: 'healthy',
        healthCheckStatus: 'healthy',
        heartbeatStatus: 'active',
        hasIncident: false,
        incident: null,
      });
    });

    it('should return cached status when available', async () => {
      const cachedStatus = {
        serviceId,
        overallStatus: 'healthy',
        cached: true,
      };
      
      await mockStatusCache.put(`status:${serviceId}`, JSON.stringify(cachedStatus));

      const request = new Request(`https://monitor.mech.is/api/services/${serviceId}/status`);
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(response.headers.get('X-Cache')).toBe('HIT');

      const body = await response.json();
      expect(body).toEqual(cachedStatus);
      
      // Should not have called database methods
      expect(mockMongoDB.getRecentHealthChecks).not.toHaveBeenCalled();
    });

    it('should return 404 for non-existent service', async () => {
      mockMongoDB.getServiceConfig.mockResolvedValue(null);

      const request = new Request('https://monitor.mech.is/api/services/nonexistent/status');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(404);

      const body = await response.json();
      expect(body).toHaveProperty('error', 'Service not found');
    });

    it('should include incident information when present', async () => {
      const incident = createMockIncident({
        serviceId,
        incidentType: 'health_check_failure',
        severity: 'major',
      });

      mockMongoDB.getRecentHealthChecks.mockResolvedValue([]);
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(null);
      mockMongoDB.getOpenIncident.mockResolvedValue(incident);

      const request = new Request(`https://monitor.mech.is/api/services/${serviceId}/status`);
      const response = await monitorWorker.fetch(request, env);

      const body = await response.json();
      expect(body.hasIncident).toBe(true);
      expect(body.incident).toMatchObject({
        type: 'health_check_failure',
        severity: 'major',
        detectedAt: expect.any(String),
      });
    });

    it('should handle database errors', async () => {
      mockMongoDB.getServiceConfig.mockRejectedValue(new Error('Database error'));

      const request = new Request(`https://monitor.mech.is/api/services/${serviceId}/status`);
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(500);

      const body = await response.json();
      expect(body).toHaveProperty('error', 'Internal server error');
    });
  });

  describe('GET /api/services', () => {
    it('should return all services with status', async () => {
      const services = [
        createMockServiceConfig({ serviceId: 'service-1', serviceName: 'Service 1' }),
        createMockServiceConfig({ serviceId: 'service-2', serviceName: 'Service 2' }),
      ];

      const healthChecks = [
        createMockHealthCheck({ serviceId: 'service-1', status: 'healthy' }),
        createMockHealthCheck({ serviceId: 'service-2', status: 'unhealthy' }),
      ];

      const trackings = [
        createMockHeartbeatTracking({ serviceId: 'service-1', status: 'active' }),
        createMockHeartbeatTracking({ serviceId: 'service-2', status: 'missing' }),
      ];

      mockMongoDB.getAllServiceConfigs.mockResolvedValue(services);
      mockMongoDB.getRecentHealthChecks
        .mockResolvedValueOnce([healthChecks[0]])
        .mockResolvedValueOnce([healthChecks[1]]);
      mockMongoDB.getHeartbeatTracking
        .mockResolvedValueOnce(trackings[0])
        .mockResolvedValueOnce(trackings[1]);
      mockMongoDB.getOpenIncident.mockResolvedValue(null);

      const request = new Request('https://monitor.mech.is/api/services');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body).toHaveLength(2);
      
      expect(body[0]).toMatchObject({
        serviceId: 'service-1',
        serviceName: 'Service 1',
        overallStatus: 'healthy',
        hasIncident: false,
      });

      expect(body[1]).toMatchObject({
        serviceId: 'service-2',
        serviceName: 'Service 2',
        overallStatus: 'unhealthy',
        hasIncident: false,
      });
    });

    it('should handle empty services list', async () => {
      mockMongoDB.getAllServiceConfigs.mockResolvedValue([]);

      const request = new Request('https://monitor.mech.is/api/services');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body).toEqual([]);
    });

    it('should handle database errors', async () => {
      mockMongoDB.getAllServiceConfigs.mockRejectedValue(new Error('Database error'));

      const request = new Request('https://monitor.mech.is/api/services');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(500);
    });
  });

  describe('GET /api/services/:serviceId/history', () => {
    const serviceId = 'mech-queue';

    it('should return service history with default limit', async () => {
      const healthChecks = [createMockHealthCheck({ serviceId })];
      const heartbeats = [createMockHeartbeat({ serviceId })];

      mockMongoDB.getRecentHealthChecks.mockResolvedValue(healthChecks);
      mockMongoDB.getRecentHeartbeats.mockResolvedValue(heartbeats);

      const request = new Request(`https://monitor.mech.is/api/services/${serviceId}/history`);
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getRecentHealthChecks).toHaveBeenCalledWith(serviceId, 50);
      expect(mockMongoDB.getRecentHeartbeats).toHaveBeenCalledWith(serviceId, 50);

      const body = await response.json();
      expect(body).toMatchObject({
        healthChecks,
        heartbeats,
      });
    });

    it('should respect custom limit parameter', async () => {
      mockMongoDB.getRecentHealthChecks.mockResolvedValue([]);
      mockMongoDB.getRecentHeartbeats.mockResolvedValue([]);

      const request = new Request(`https://monitor.mech.is/api/services/${serviceId}/history?limit=10`);
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getRecentHealthChecks).toHaveBeenCalledWith(serviceId, 10);
      expect(mockMongoDB.getRecentHeartbeats).toHaveBeenCalledWith(serviceId, 10);
    });

    it('should handle invalid limit parameter', async () => {
      mockMongoDB.getRecentHealthChecks.mockResolvedValue([]);
      mockMongoDB.getRecentHeartbeats.mockResolvedValue([]);

      const request = new Request(`https://monitor.mech.is/api/services/${serviceId}/history?limit=invalid`);
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      // Should use default limit (NaN converts to default)
      expect(mockMongoDB.getRecentHealthChecks).toHaveBeenCalledWith(serviceId, 50);
    });
  });

  describe('POST /api/issues', () => {
    it('should create reported issue successfully', async () => {
      const issueData = createReportedIssue();
      mockMongoDB.createReportedIssue.mockResolvedValue({});

      const request = new Request('https://monitor.mech.is/api/issues', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(issueData)
      });

      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.createReportedIssue).toHaveBeenCalledWith(
        expect.objectContaining({
          source: issueData.source,
          title: issueData.title,
          description: issueData.description,
          severity: issueData.severity,
          status: 'new',
          createdAt: expect.any(Date),
          updatedAt: expect.any(Date),
        })
      );

      const body = await response.json();
      expect(body).toEqual({
        success: true,
        message: 'Issue reported successfully'
      });
    });

    it('should handle minimal issue data', async () => {
      const minimalIssue = {
        title: 'Test issue'
      };

      mockMongoDB.createReportedIssue.mockResolvedValue({});

      const request = new Request('https://monitor.mech.is/api/issues', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(minimalIssue)
      });

      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.createReportedIssue).toHaveBeenCalledWith(
        expect.objectContaining({
          source: 'user', // default
          title: 'Test issue',
          description: '', // default
          severity: 'minor', // default
          category: 'general', // default
          status: 'new',
        })
      );
    });

    it('should handle database errors', async () => {
      mockMongoDB.createReportedIssue.mockRejectedValue(new Error('Database error'));

      const request = new Request('https://monitor.mech.is/api/issues', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Test' })
      });

      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(400);
    });
  });

  describe('GET /api/issues', () => {
    it('should return all issues without filters', async () => {
      const issues = [
        createReportedIssue({ title: 'Issue 1' }),
        createReportedIssue({ title: 'Issue 2' }),
      ];

      mockMongoDB.getReportedIssues.mockResolvedValue(issues);

      const request = new Request('https://monitor.mech.is/api/issues');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getReportedIssues).toHaveBeenCalledWith({});

      const body = await response.json();
      expect(body).toEqual(issues);
    });

    it('should filter issues by status', async () => {
      const issues = [createReportedIssue({ status: 'resolved' })];
      mockMongoDB.getReportedIssues.mockResolvedValue(issues);

      const request = new Request('https://monitor.mech.is/api/issues?status=resolved');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getReportedIssues).toHaveBeenCalledWith({
        status: 'resolved'
      });
    });

    it('should filter issues by serviceId', async () => {
      const issues = [createReportedIssue({ serviceId: 'mech-queue' })];
      mockMongoDB.getReportedIssues.mockResolvedValue(issues);

      const request = new Request('https://monitor.mech.is/api/issues?serviceId=mech-queue');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getReportedIssues).toHaveBeenCalledWith({
        serviceId: 'mech-queue'
      });
    });

    it('should handle multiple filters', async () => {
      mockMongoDB.getReportedIssues.mockResolvedValue([]);

      const request = new Request('https://monitor.mech.is/api/issues?status=open&serviceId=mech-llm');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getReportedIssues).toHaveBeenCalledWith({
        status: 'open',
        serviceId: 'mech-llm'
      });
    });
  });

  describe('GET /api/incidents', () => {
    it('should return recent incidents with default limit', async () => {
      const incidents = [
        createMockIncident({ serviceId: 'service-1' }),
        createMockIncident({ serviceId: 'service-2' }),
      ];

      mockMongoDB.getRecentIncidents.mockResolvedValue(incidents);

      const request = new Request('https://monitor.mech.is/api/incidents');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getRecentIncidents).toHaveBeenCalledWith(20);

      const body = await response.json();
      expect(body).toEqual(incidents);
    });

    it('should respect custom limit parameter', async () => {
      mockMongoDB.getRecentIncidents.mockResolvedValue([]);

      const request = new Request('https://monitor.mech.is/api/incidents?limit=50');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);
      expect(mockMongoDB.getRecentIncidents).toHaveBeenCalledWith(50);
    });
  });

  describe('GET /api/dashboard', () => {
    it('should return dashboard data', async () => {
      const services = [
        createMockServiceConfig({ serviceId: 'service-1' }),
        createMockServiceConfig({ serviceId: 'service-2' }),
        createMockServiceConfig({ serviceId: 'service-3' }),
      ];

      const dashboardMetrics = {
        totalServices: 3,
        activeIncidents: 1,
        resolvedIncidentsToday: 2,
      };

      const healthChecks = [
        [createMockHealthCheck({ serviceId: 'service-1', status: 'healthy' })],
        [createMockHealthCheck({ serviceId: 'service-2', status: 'unhealthy' })],
        [createMockHealthCheck({ serviceId: 'service-3', status: 'degraded' })],
      ];

      const trackings = [
        createMockHeartbeatTracking({ serviceId: 'service-1' }),
        createMockHeartbeatTracking({ serviceId: 'service-2' }),
        createMockHeartbeatTracking({ serviceId: 'service-3' }),
      ];

      mockMongoDB.getAllServiceConfigs.mockResolvedValue(services);
      mockMongoDB.getDashboardMetrics.mockResolvedValue(dashboardMetrics);
      
      // Mock individual service calls
      mockMongoDB.getRecentHealthChecks
        .mockResolvedValueOnce(healthChecks[0])
        .mockResolvedValueOnce(healthChecks[1])
        .mockResolvedValueOnce(healthChecks[2]);
        
      mockMongoDB.getHeartbeatTracking
        .mockResolvedValueOnce(trackings[0])
        .mockResolvedValueOnce(trackings[1])
        .mockResolvedValueOnce(trackings[2]);

      const request = new Request('https://monitor.mech.is/api/dashboard');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body).toMatchObject({
        totalServices: 3,
        healthyServices: 1,
        degradedServices: 1, 
        unhealthyServices: 1,
        activeIncidents: 1,
        resolvedIncidentsToday: 2,
        services: expect.arrayContaining([
          expect.objectContaining({ serviceId: 'service-1', overallStatus: 'healthy' }),
          expect.objectContaining({ serviceId: 'service-2', overallStatus: 'unhealthy' }),
          expect.objectContaining({ serviceId: 'service-3', overallStatus: 'degraded' }),
        ])
      });
    });

    it('should handle empty services', async () => {
      mockMongoDB.getAllServiceConfigs.mockResolvedValue([]);
      mockMongoDB.getDashboardMetrics.mockResolvedValue({
        totalServices: 0,
        activeIncidents: 0,
        resolvedIncidentsToday: 0,
      });

      const request = new Request('https://monitor.mech.is/api/dashboard');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(200);

      const body = await response.json();
      expect(body).toMatchObject({
        totalServices: 0,
        healthyServices: 0,
        degradedServices: 0,
        unhealthyServices: 0,
        services: [],
      });
    });
  });

  describe('404 handler', () => {
    it('should return 404 for unmatched routes', async () => {
      const request = new Request('https://monitor.mech.is/nonexistent');
      const response = await monitorWorker.fetch(request, env);

      expect(response.status).toBe(404);

      const body = await response.json();
      expect(body).toHaveProperty('error');
    });
  });

  describe('scheduled handlers', () => {
    it('should run health checks on 3-minute schedule', async () => {
      const event = {
        cron: '*/3 * * * *',
        scheduledTime: Date.now(),
        type: 'scheduled'
      } as ScheduledEvent;

      const ctx = {
        waitUntil: jest.fn(),
        passThroughOnException: jest.fn(),
      } as ExecutionContext;

      await monitorWorker.scheduled(event, env, ctx);

      expect(HealthChecker).toHaveBeenCalledWith(mockMongoDB);
      expect(mockHealthChecker.performScheduledChecks).toHaveBeenCalledWith(env);
    });

    it('should run heartbeat checks on 30-second schedule', async () => {
      const event = {
        cron: '*/30 * * * * *',
        scheduledTime: Date.now(),
        type: 'scheduled'
      } as ScheduledEvent;

      const ctx = {
        waitUntil: jest.fn(),
        passThroughOnException: jest.fn(),
      } as ExecutionContext;

      await monitorWorker.scheduled(event, env, ctx);

      expect(HeartbeatProcessor).toHaveBeenCalledWith(mockMongoDB, env);
      expect(mockHeartbeatProcessor.checkMissingHeartbeats).toHaveBeenCalled();
    });
  });
});
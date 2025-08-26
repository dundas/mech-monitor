import { HealthChecker } from '../../src/lib/health-check';
import { MongoDBClient } from '../../src/lib/mongodb';
import { ServiceConfig, HealthCheck } from '../../src/types';
import {
  createMockEnv,
  createMockServiceConfig,
  createMockIncident,
  mockMongoSuccess,
} from '../utils/mocks';
import { SAMPLE_HEALTH_RESPONSES } from '../utils/fixtures';
import { createTimeoutError, flushPromises } from '../utils/helpers';

// Mock the Slack integration module
jest.mock('../../src/lib/slack', () => ({
  SlackIntegration: jest.fn().mockImplementation(() => ({
    sendIncidentAlert: jest.fn().mockResolvedValue(true),
  })),
}));

describe('HealthChecker', () => {
  let healthChecker: HealthChecker;
  let mockMongoDB: jest.Mocked<MongoDBClient>;
  let env: any;

  beforeEach(() => {
    env = createMockEnv();
    mockMongoDB = {
      saveHealthCheck: jest.fn().mockResolvedValue({}),
      getAllServiceConfigs: jest.fn().mockResolvedValue([]),
      getServiceConfig: jest.fn().mockResolvedValue(null),
      getOpenIncident: jest.fn().mockResolvedValue(null),
      createIncident: jest.fn().mockResolvedValue({}),
      updateIncident: jest.fn().mockResolvedValue({}),
    } as any;

    healthChecker = new HealthChecker(mockMongoDB);
  });

  describe('checkService', () => {
    let service: ServiceConfig;

    beforeEach(() => {
      service = createMockServiceConfig({
        healthEndpoint: 'https://test-service.com/health',
        checkTimeout: 5000,
      });
    });

    it('should perform successful health check', async () => {
      const responseData = SAMPLE_HEALTH_RESPONSES.healthy;
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => responseData,
      });

      const result = await healthChecker.checkService(service);

      expect(global.fetch).toHaveBeenCalledWith(
        service.healthEndpoint,
        expect.objectContaining({
          method: 'GET',
          signal: expect.any(Object),
          headers: {
            'User-Agent': 'Mech-Monitor/1.0',
          },
        })
      );

      expect(result).toMatchObject({
        serviceId: service.serviceId,
        checkType: 'active',
        status: 'healthy',
        responseTime: expect.any(Number),
        statusCode: 200,
        timestamp: expect.any(Date),
        metadata: responseData.metrics,
      });

      expect(result.responseTime).toBeGreaterThan(0);
      expect(mockMongoDB.saveHealthCheck).toHaveBeenCalledWith(result);
    });

    it('should handle degraded service status', async () => {
      const responseData = SAMPLE_HEALTH_RESPONSES.degraded;
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => responseData,
      });

      const result = await healthChecker.checkService(service);

      expect(result.status).toBe('degraded');
      expect(result.statusCode).toBe(200);
      expect(result.metadata).toEqual(responseData.metrics);
    });

    it('should handle unhealthy service status', async () => {
      const responseData = SAMPLE_HEALTH_RESPONSES.unhealthy;
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => responseData,
      });

      const result = await healthChecker.checkService(service);

      expect(result.status).toBe('unhealthy');
      expect(result.statusCode).toBe(200);
    });

    it('should handle HTTP error responses', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      });

      const result = await healthChecker.checkService(service);

      expect(result).toMatchObject({
        serviceId: service.serviceId,
        status: 'unhealthy',
        responseTime: expect.any(Number),
        statusCode: 503,
        errorMessage: 'HTTP 503: Service Unavailable',
      });
    });

    it('should handle network timeouts', async () => {
      (global.fetch as jest.Mock).mockRejectedValueOnce(createTimeoutError());

      const result = await healthChecker.checkService(service);

      expect(result).toMatchObject({
        serviceId: service.serviceId,
        status: 'unhealthy',
        errorMessage: `Timeout after ${service.checkTimeout}ms`,
      });
    });

    it('should handle network errors', async () => {
      const networkError = new Error('Network unreachable');
      (global.fetch as jest.Mock).mockRejectedValueOnce(networkError);

      const result = await healthChecker.checkService(service);

      expect(result).toMatchObject({
        serviceId: service.serviceId,
        status: 'unhealthy',
        errorMessage: 'Network unreachable',
      });
    });

    it('should handle JSON parsing errors gracefully', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error('Invalid JSON');
        },
      });

      const result = await healthChecker.checkService(service);

      expect(result.status).toBe('healthy'); // Falls back to HTTP status
      expect(result.statusCode).toBe(200);
      expect(result.metadata).toBeUndefined();
    });

    describe('determineHealthStatus', () => {
      it('should determine healthy status from explicit status field', async () => {
        const responses = [
          { status: 'healthy' },
          { status: 'ok' },
          { status: 'up' },
        ];

        for (const responseData of responses) {
          (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => responseData,
          });

          const result = await healthChecker.checkService(service);
          expect(result.status).toBe('healthy');
        }
      });

      it('should determine degraded status from status field', async () => {
        const responses = [
          { status: 'degraded' },
          { status: 'warning' },
        ];

        for (const responseData of responses) {
          (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => responseData,
          });

          const result = await healthChecker.checkService(service);
          expect(result.status).toBe('degraded');
        }
      });

      it('should determine unhealthy status from status field', async () => {
        const responses = [
          { status: 'unhealthy' },
          { status: 'down' },
          { status: 'error' },
        ];

        for (const responseData of responses) {
          (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => responseData,
          });

          const result = await healthChecker.checkService(service);
          expect(result.status).toBe('unhealthy');
        }
      });

      it('should use healthy boolean field', async () => {
        (global.fetch as jest.Mock).mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ healthy: true }),
        });

        const result = await healthChecker.checkService(service);
        expect(result.status).toBe('healthy');
      });

      it('should detect unhealthy from error fields', async () => {
        const responses = [
          { errors: ['Database connection failed'] },
          { error: 'Critical failure' },
        ];

        for (const responseData of responses) {
          (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => responseData,
          });

          const result = await healthChecker.checkService(service);
          expect(result.status).toBe('unhealthy');
        }
      });

      it('should map HTTP status codes to health status', async () => {
        // Test 4xx errors -> degraded
        (global.fetch as jest.Mock).mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        });

        let result = await healthChecker.checkService(service);
        expect(result.status).toBe('degraded');

        // Test 5xx errors -> unhealthy  
        (global.fetch as jest.Mock).mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        });

        result = await healthChecker.checkService(service);
        expect(result.status).toBe('unhealthy');
      });
    });
  });

  describe('checkServiceWithRetry', () => {
    let service: ServiceConfig;

    beforeEach(() => {
      service = createMockServiceConfig({ retryCount: 2 });
    });

    it('should not retry on successful check', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ status: 'healthy' }),
      });

      await healthChecker['checkServiceWithRetry'](service);

      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('should retry on failed checks', async () => {
      // First two calls fail, third succeeds
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ status: 'healthy' }),
        });

      const result = await healthChecker['checkServiceWithRetry'](service);

      expect(global.fetch).toHaveBeenCalledTimes(3);
      expect(result.status).toBe('healthy');
    });

    it('should stop retrying after max attempts', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });

      const result = await healthChecker['checkServiceWithRetry'](service);

      expect(global.fetch).toHaveBeenCalledTimes(3); // Initial + 2 retries
      expect(result.status).toBe('unhealthy');
    });

    it('should implement exponential backoff', async () => {
      jest.spyOn(global, 'setTimeout').mockImplementation((callback: any) => {
        callback();
        return {} as any;
      });

      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });

      await healthChecker['checkServiceWithRetry'](service);

      expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 1000); // First retry
      expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 2000); // Second retry
    });
  });

  describe('checkMultipleServices', () => {
    it('should check multiple services with concurrency control', async () => {
      const services = Array.from({ length: 12 }, (_, i) => 
        createMockServiceConfig({ serviceId: `service-${i}` })
      );

      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ status: 'healthy' }),
      });

      const results = await healthChecker.checkMultipleServices(services);

      expect(results).toHaveLength(12);
      expect(global.fetch).toHaveBeenCalledTimes(12);
      
      // Each result should have the correct service ID
      results.forEach((result, index) => {
        expect(result.serviceId).toBe(`service-${index}`);
      });
    });

    it('should handle mixed success and failure results', async () => {
      const services = [
        createMockServiceConfig({ serviceId: 'healthy-service' }),
        createMockServiceConfig({ serviceId: 'unhealthy-service' }),
      ];

      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ status: 'healthy' }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        });

      const results = await healthChecker.checkMultipleServices(services);

      expect(results).toHaveLength(2);
      expect(results[0].status).toBe('healthy');
      expect(results[0].serviceId).toBe('healthy-service');
      expect(results[1].status).toBe('unhealthy');
      expect(results[1].serviceId).toBe('unhealthy-service');
    });
  });

  describe('performScheduledChecks', () => {
    it('should check all active services with correct monitoring mode', async () => {
      const services = [
        createMockServiceConfig({ 
          serviceId: 'active-service', 
          isActive: true, 
          monitoringMode: 'active' 
        }),
        createMockServiceConfig({ 
          serviceId: 'hybrid-service', 
          isActive: true, 
          monitoringMode: 'hybrid' 
        }),
        createMockServiceConfig({ 
          serviceId: 'passive-service', 
          isActive: true, 
          monitoringMode: 'passive' 
        }),
        createMockServiceConfig({ 
          serviceId: 'inactive-service', 
          isActive: false, 
          monitoringMode: 'active' 
        }),
      ];

      mockMongoDB.getAllServiceConfigs.mockResolvedValue(services);
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ status: 'healthy' }),
      });

      const results = await healthChecker.performScheduledChecks(env);

      // Should only check active services that are not passive-only
      expect(results).toHaveLength(2);
      expect(results![0].serviceId).toBe('active-service');
      expect(results![1].serviceId).toBe('hybrid-service');
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('should handle unhealthy services and create incidents', async () => {
      const service = createMockServiceConfig({ serviceId: 'failing-service' });
      mockMongoDB.getAllServiceConfigs.mockResolvedValue([service]);
      mockMongoDB.getServiceConfig.mockResolvedValue(service);

      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });

      await healthChecker.performScheduledChecks(env);

      expect(mockMongoDB.getOpenIncident).toHaveBeenCalledWith('failing-service');
      expect(mockMongoDB.createIncident).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceId: 'failing-service',
          incidentType: 'health_check_failure',
          status: 'open',
          severity: 'major',
          detectedBy: 'active_check',
        })
      );
    });

    it('should update existing incidents instead of creating new ones', async () => {
      const service = createMockServiceConfig();
      const existingIncident = createMockIncident({
        _id: 'existing-incident-id',
        errorDetails: { failedChecks: 2, message: 'Previous failure' },
      });

      mockMongoDB.getAllServiceConfigs.mockResolvedValue([service]);
      mockMongoDB.getOpenIncident.mockResolvedValue(existingIncident);

      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });

      await healthChecker.performScheduledChecks(env);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
      expect(mockMongoDB.updateIncident).toHaveBeenCalledWith(
        'existing-incident-id',
        expect.objectContaining({
          errorDetails: expect.objectContaining({
            failedChecks: 3, // Incremented from 2
          }),
        })
      );
    });

    it('should handle empty service list gracefully', async () => {
      mockMongoDB.getAllServiceConfigs.mockResolvedValue([]);

      const result = await healthChecker.performScheduledChecks(env);

      expect(result).toBeUndefined();
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });

  describe('handleUnhealthyService', () => {
    it('should send Slack notification for new incidents', async () => {
      const healthCheck: HealthCheck = {
        serviceId: 'test-service',
        checkType: 'active',
        status: 'unhealthy',
        responseTime: 5000,
        statusCode: 500,
        errorMessage: 'Service unavailable',
        timestamp: new Date(),
      };

      const service = createMockServiceConfig();
      mockMongoDB.getServiceConfig.mockResolvedValue(service);

      const { SlackIntegration } = await import('../../src/lib/slack');
      const mockSlack = new SlackIntegration(env, mockMongoDB);

      await healthChecker['handleUnhealthyService'](healthCheck, env);

      expect(mockMongoDB.createIncident).toHaveBeenCalled();
      expect(SlackIntegration).toHaveBeenCalledWith(env, mockMongoDB);
      expect(mockSlack.sendIncidentAlert).toHaveBeenCalled();
    });

    it('should skip processing if service config not found', async () => {
      const healthCheck: HealthCheck = {
        serviceId: 'nonexistent-service',
        checkType: 'active',
        status: 'unhealthy',
        responseTime: 5000,
        timestamp: new Date(),
      };

      mockMongoDB.getServiceConfig.mockResolvedValue(null);

      await healthChecker['handleUnhealthyService'](healthCheck, env);

      expect(mockMongoDB.createIncident).not.toHaveBeenCalled();
    });
  });
});
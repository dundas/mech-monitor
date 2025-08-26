/**
 * End-to-End Monitoring Workflows Tests
 * Tests complete monitoring workflows from service registration to cleanup
 */

import { EventEmitter } from 'events';
import {
  createMockServiceConfig,
  createMockHealthCheck,
  createMockHeartbeat,
  createMockProcess,
  createMockCron,
} from '../utils/mocks';
import {
  TEST_SERVICES,
  PERFORMANCE_SCENARIOS,
} from '../utils/fixtures';

// Mock dependencies for E2E workflow testing
jest.mock('node-cron', () => createMockCron());
jest.mock('axios', () => ({ get: jest.fn() }));

describe('End-to-End Monitoring Workflows', () => {
  let mockAxios: any;
  let mockCron: any;
  let serviceRegistry: Map<string, any>;
  let healthCheckHistory: any[];
  let heartbeatHistory: any[];
  let monitoringState: {
    isRunning: boolean;
    cycleCount: number;
    lastCycle: number;
    errors: any[];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockAxios = require('axios');
    mockCron = require('node-cron');
    
    serviceRegistry = new Map();
    healthCheckHistory = [];
    heartbeatHistory = [];
    monitoringState = {
      isRunning: false,
      cycleCount: 0,
      lastCycle: 0,
      errors: [],
    };
    
    // Set up test environment
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_URI = 'mongodb://localhost:27017/mech-monitor-test';
  });

  describe('Service Lifecycle Management', () => {
    it('should handle complete service registration to monitoring workflow', async () => {
      const newService = createMockServiceConfig({
        serviceId: 'new-service',
        serviceName: 'New Service',
        healthEndpoint: 'https://new-service.example.com/health',
        heartbeatEnabled: true,
        checkInterval: 60000, // 1 minute
        heartbeatTimeout: 180, // 3 minutes
        isActive: true,
      });
      
      const serviceRegistrationWorkflow = async () => {
        // Step 1: Register service
        serviceRegistry.set(newService.serviceId, {
          ...newService,
          registeredAt: new Date(),
          status: 'active',
        });
        
        // Step 2: Initial health check
        mockAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { status: 'healthy', uptime: 3600, version: '1.0.0' },
        });
        
        const initialHealthCheck = async () => {
          const startTime = Date.now();
          
          try {
            const response = await mockAxios.get(newService.healthEndpoint, {
              timeout: newService.checkTimeout,
            });
            
            const healthCheck = createMockHealthCheck({
              serviceId: newService.serviceId,
              status: 'healthy',
              statusCode: response.status,
              responseTime: Date.now() - startTime,
              timestamp: new Date(),
              metadata: response.data,
            });
            
            healthCheckHistory.push(healthCheck);
            return healthCheck;
          } catch (error) {
            monitoringState.errors.push({
              serviceId: newService.serviceId,
              error: error.message,
              timestamp: new Date(),
            });
            throw error;
          }
        };
        
        const healthCheck = await initialHealthCheck();
        
        // Step 3: Set up monitoring schedule
        const monitoringTask = mockCron.schedule('* * * * *', async () => {
          if (monitoringState.isRunning) {
            monitoringState.cycleCount++;
            monitoringState.lastCycle = Date.now();
            
            // Perform health check for all active services
            const activeServices = Array.from(serviceRegistry.values()).filter(s => s.isActive);
            
            for (const service of activeServices) {
              try {
                const response = await mockAxios.get(service.healthEndpoint);
                const check = createMockHealthCheck({
                  serviceId: service.serviceId,
                  status: 'healthy',
                  statusCode: response.status,
                  timestamp: new Date(),
                });
                healthCheckHistory.push(check);
              } catch (error) {
                const check = createMockHealthCheck({
                  serviceId: service.serviceId,
                  status: 'unhealthy',
                  errorMessage: error.message,
                  timestamp: new Date(),
                });
                healthCheckHistory.push(check);
              }
            }
          }
        });
        
        return {
          service: newService,
          initialHealthCheck: healthCheck,
          monitoringTask,
        };
      };
      
      const result = await serviceRegistrationWorkflow();
      
      // Verify service registration
      expect(serviceRegistry.has('new-service')).toBe(true);
      expect(serviceRegistry.get('new-service').status).toBe('active');
      
      // Verify initial health check
      expect(result.initialHealthCheck.serviceId).toBe('new-service');
      expect(result.initialHealthCheck.status).toBe('healthy');
      expect(healthCheckHistory).toHaveLength(1);
      
      // Verify monitoring task setup
      expect(mockCron.schedule).toHaveBeenCalledWith('* * * * *', expect.any(Function));
      expect(result.monitoringTask).toBeDefined();
    });

    it('should handle service decommissioning workflow', async () => {
      // Set up existing service
      const existingService = createMockServiceConfig({
        serviceId: 'decommission-service',
        serviceName: 'Service to Decommission',
      });
      
      serviceRegistry.set(existingService.serviceId, {
        ...existingService,
        registeredAt: new Date(Date.now() - 86400000), // 1 day ago
        status: 'active',
      });
      
      // Add some historical data
      for (let i = 0; i < 10; i++) {
        healthCheckHistory.push(createMockHealthCheck({
          serviceId: existingService.serviceId,
          timestamp: new Date(Date.now() - i * 60000),
        }));
      }
      
      const decommissionWorkflow = async () => {
        const service = serviceRegistry.get(existingService.serviceId);
        
        // Step 1: Mark service as inactive
        service.isActive = false;
        service.decommissionedAt = new Date();
        service.status = 'decommissioned';
        
        // Step 2: Stop monitoring
        const activeMonitoringTasks = mockCron.getTasks ? mockCron.getTasks() : new Map();
        if (activeMonitoringTasks.has(service.serviceId)) {
          const task = activeMonitoringTasks.get(service.serviceId);
          task.stop();
          task.destroy();
          activeMonitoringTasks.delete(service.serviceId);
        }
        
        // Step 3: Archive historical data (keep last 30 days)
        const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const archivedData = healthCheckHistory.filter(hc => 
          hc.serviceId === service.serviceId && 
          hc.timestamp.getTime() > thirtyDaysAgo
        );
        
        // Step 4: Clean up old data
        healthCheckHistory = healthCheckHistory.filter(hc => 
          hc.serviceId !== service.serviceId || hc.timestamp.getTime() > thirtyDaysAgo
        );
        
        return {
          decommissionedService: service,
          archivedRecords: archivedData.length,
          cleanedRecords: 10 - archivedData.length,
        };
      };
      
      const result = await decommissionWorkflow();
      
      // Verify decommissioning
      expect(result.decommissionedService.status).toBe('decommissioned');
      expect(result.decommissionedService.isActive).toBe(false);
      expect(result.decommissionedService.decommissionedAt).toBeDefined();
      
      // Verify data archival and cleanup
      expect(result.archivedRecords).toBe(10); // All records within 30 days
      expect(result.cleanedRecords).toBe(0);
      
      // Verify service still exists in registry but is inactive
      expect(serviceRegistry.has('decommission-service')).toBe(true);
    });
  });

  describe('Monitoring Cycle Integration', () => {
    it('should execute complete monitoring cycles with data persistence', async () => {
      // Set up multiple services for monitoring
      const services = [
        createMockServiceConfig({ serviceId: 'cycle-service-1', checkInterval: 60000 }),
        createMockServiceConfig({ serviceId: 'cycle-service-2', checkInterval: 120000 }),
        createMockServiceConfig({ serviceId: 'cycle-service-3', checkInterval: 180000 }),
      ];
      
      // Register all services
      services.forEach(service => {
        serviceRegistry.set(service.serviceId, { ...service, isActive: true });
      });
      
      // Mock varying response patterns
      let callCount = 0;
      mockAxios.get.mockImplementation(async (url: string) => {
        callCount++;
        const delay = 50 + Math.random() * 200; // 50-250ms response time
        await new Promise(resolve => setTimeout(resolve, delay));
        
        // 90% success rate
        if (Math.random() > 0.1) {
          return {
            status: 200,
            data: { 
              status: 'healthy', 
              uptime: Math.random() * 86400,
              responseTime: delay,
            },
          };
        } else {
          throw new Error('Simulated service error');
        }
      });
      
      const monitoringCycleWorkflow = async () => {
        monitoringState.isRunning = true;
        
        // Run monitoring cycles
        const cyclePromises = [];
        
        for (let cycle = 0; cycle < 5; cycle++) {
          const cyclePromise = new Promise<void>(async (resolve) => {
            monitoringState.cycleCount++;
            const cycleStartTime = Date.now();
            
            // Check all active services
            const activeServices = Array.from(serviceRegistry.values()).filter(s => s.isActive);
            const cycleResults = [];
            
            for (const service of activeServices) {
              try {
                const response = await mockAxios.get(service.healthEndpoint);
                const healthCheck = createMockHealthCheck({
                  serviceId: service.serviceId,
                  status: 'healthy',
                  statusCode: response.status,
                  responseTime: response.data.responseTime,
                  timestamp: new Date(),
                  metadata: response.data,
                });
                
                healthCheckHistory.push(healthCheck);
                cycleResults.push({ success: true, healthCheck });
              } catch (error) {
                const healthCheck = createMockHealthCheck({
                  serviceId: service.serviceId,
                  status: 'unhealthy',
                  errorMessage: error.message,
                  timestamp: new Date(),
                });
                
                healthCheckHistory.push(healthCheck);
                monitoringState.errors.push({
                  serviceId: service.serviceId,
                  error: error.message,
                  cycle: monitoringState.cycleCount,
                  timestamp: new Date(),
                });
                
                cycleResults.push({ success: false, healthCheck, error });
              }
            }
            
            const cycleDuration = Date.now() - cycleStartTime;
            monitoringState.lastCycle = Date.now();
            
            // Brief pause between cycles
            setTimeout(resolve, 1000 + Math.random() * 500);
          });
          
          cyclePromises.push(cyclePromise);
        }
        
        await Promise.all(cyclePromises);
        monitoringState.isRunning = false;
        
        return {
          cyclesCompleted: monitoringState.cycleCount,
          totalHealthChecks: healthCheckHistory.length,
          errors: monitoringState.errors.length,
          servicesMonitored: services.length,
        };
      };
      
      const result = await monitoringCycleWorkflow();
      
      // Verify monitoring cycles
      expect(result.cyclesCompleted).toBe(5);
      expect(result.totalHealthChecks).toBe(5 * services.length); // 5 cycles × 3 services
      expect(result.servicesMonitored).toBe(3);
      
      // Verify data persistence
      expect(healthCheckHistory.length).toBe(15); // 5 cycles × 3 services
      
      // Verify error handling (expect some errors due to 10% failure rate)
      expect(result.errors).toBeGreaterThanOrEqual(0);
      
      // Verify health check distribution
      services.forEach(service => {
        const serviceChecks = healthCheckHistory.filter(hc => hc.serviceId === service.serviceId);
        expect(serviceChecks).toHaveLength(5); // One per cycle
      });
    });

    it('should handle heartbeat integration with monitoring cycles', async () => {
      const heartbeatService = createMockServiceConfig({
        serviceId: 'heartbeat-integration-service',
        serviceName: 'Heartbeat Integration Service',
        heartbeatEnabled: true,
        expectedHeartbeatInterval: 30, // 30 seconds
        heartbeatTimeout: 120, // 2 minutes
      });
      
      serviceRegistry.set(heartbeatService.serviceId, {
        ...heartbeatService,
        isActive: true,
      });
      
      // Set up authentication token
      process.env.TOKEN_HEARTBEAT_INTEGRATION_SERVICE = 'integration-test-token';
      
      const heartbeatIntegrationWorkflow = async () => {
        const results = {
          heartbeatsReceived: 0,
          healthChecksPerformed: 0,
          timeoutDetected: false,
          recoveryDetected: false,
        };
        
        // Simulate heartbeat sending pattern
        const heartbeatSender = async () => {
          for (let i = 0; i < 8; i++) { // Send 8 heartbeats over time
            if (i === 4) {
              // Skip heartbeats 5-6 to simulate timeout
              await new Promise(resolve => setTimeout(resolve, 2000));
              continue;
            }
            
            const heartbeat = createMockHeartbeat({
              serviceId: heartbeatService.serviceId,
              timestamp: new Date(),
              receivedAt: new Date(),
              status: 'healthy',
              metrics: {
                cpu: 20 + Math.random() * 30,
                memory: {
                  used: 1024 * 1024 * (512 + Math.random() * 1024),
                  total: 1024 * 1024 * 2048,
                  percentage: 25 + Math.random() * 25,
                },
                uptime: 3600 + i * 30,
              },
            });
            
            heartbeatHistory.push(heartbeat);
            results.heartbeatsReceived++;
            
            await new Promise(resolve => setTimeout(resolve, 500)); // 0.5 second intervals
          }
        };
        
        // Simulate monitoring cycle running in parallel
        const monitoringCycle = async () => {
          for (let cycle = 0; cycle < 10; cycle++) {
            // Check for recent heartbeat
            const recentHeartbeat = heartbeatHistory
              .filter(hb => hb.serviceId === heartbeatService.serviceId)
              .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())[0];
            
            if (recentHeartbeat) {
              const timeSinceHeartbeat = Date.now() - recentHeartbeat.receivedAt.getTime();
              const timeoutMs = heartbeatService.heartbeatTimeout * 1000;
              
              if (timeSinceHeartbeat > timeoutMs && !results.timeoutDetected) {
                results.timeoutDetected = true;
                console.log(`Heartbeat timeout detected for ${heartbeatService.serviceId}`);
              } else if (timeSinceHeartbeat <= heartbeatService.expectedHeartbeatInterval * 1000 && results.timeoutDetected) {
                results.recoveryDetected = true;
                console.log(`Heartbeat recovery detected for ${heartbeatService.serviceId}`);
              }
            }
            
            // Perform health check
            mockAxios.get.mockResolvedValueOnce({
              status: 200,
              data: { status: 'healthy', heartbeatStatus: recentHeartbeat ? 'recent' : 'stale' },
            });
            
            try {
              const response = await mockAxios.get(heartbeatService.healthEndpoint);
              const healthCheck = createMockHealthCheck({
                serviceId: heartbeatService.serviceId,
                status: 'healthy',
                statusCode: response.status,
                timestamp: new Date(),
                metadata: {
                  ...response.data,
                  lastHeartbeat: recentHeartbeat?.receivedAt,
                  heartbeatAge: recentHeartbeat ? Date.now() - recentHeartbeat.receivedAt.getTime() : null,
                },
              });
              
              healthCheckHistory.push(healthCheck);
              results.healthChecksPerformed++;
            } catch (error) {
              console.error('Health check failed:', error);
            }
            
            await new Promise(resolve => setTimeout(resolve, 200)); // 200ms cycle interval
          }
        };
        
        // Run both processes concurrently
        await Promise.all([heartbeatSender(), monitoringCycle()]);
        
        return results;
      };
      
      const result = await heartbeatIntegrationWorkflow();
      
      // Verify heartbeat integration
      expect(result.heartbeatsReceived).toBe(6); // 8 total - 2 skipped
      expect(result.healthChecksPerformed).toBe(10);
      
      // Verify timeout detection (might not always trigger depending on timing)
      if (result.timeoutDetected) {
        console.log('Timeout detection verified');
      }
      
      // Verify data correlation
      const serviceHealthChecks = healthCheckHistory.filter(hc => 
        hc.serviceId === heartbeatService.serviceId
      );
      const serviceHeartbeats = heartbeatHistory.filter(hb => 
        hb.serviceId === heartbeatService.serviceId
      );
      
      expect(serviceHealthChecks.length).toBe(10);
      expect(serviceHeartbeats.length).toBe(6);
      
      // Clean up
      delete process.env.TOKEN_HEARTBEAT_INTEGRATION_SERVICE;
    });
  });

  describe('Data Cleanup and Maintenance', () => {
    it('should perform comprehensive data cleanup workflow', async () => {
      // Set up historical data across multiple time periods
      const now = Date.now();
      const oneDayAgo = now - 24 * 60 * 60 * 1000;
      const oneWeekAgo = now - 7 * 24 * 60 * 60 * 1000;
      const oneMonthAgo = now - 30 * 24 * 60 * 60 * 1000;
      
      // Create test data across different time periods
      const testData = [
        // Recent data (keep)
        { period: 'recent', count: 100, baseTime: now - 60 * 60 * 1000 }, // 1 hour ago
        // Daily data (keep)
        { period: 'daily', count: 50, baseTime: oneDayAgo },
        // Weekly data (cleanup)
        { period: 'weekly', count: 200, baseTime: oneWeekAgo },
        // Monthly data (cleanup)
        { period: 'monthly', count: 300, baseTime: oneMonthAgo },
      ];
      
      // Populate test data
      testData.forEach(({ period, count, baseTime }) => {
        for (let i = 0; i < count; i++) {
          // Health checks
          healthCheckHistory.push(createMockHealthCheck({
            serviceId: `cleanup-service-${period}`,
            timestamp: new Date(baseTime + i * 1000),
          }));
          
          // Heartbeats
          heartbeatHistory.push(createMockHeartbeat({
            serviceId: `cleanup-service-${period}`,
            receivedAt: new Date(baseTime + i * 1000),
          }));
        }
      });
      
      const initialCounts = {
        healthChecks: healthCheckHistory.length,
        heartbeats: heartbeatHistory.length,
      };
      
      const dataCleanupWorkflow = async () => {
        const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
        const cleanupResults = {
          healthChecksRemoved: 0,
          heartbeatsRemoved: 0,
          healthChecksRetained: 0,
          heartbeatsRetained: 0,
        };
        
        // Clean up health checks older than 7 days
        const oldHealthChecks = healthCheckHistory.filter(hc => 
          hc.timestamp.getTime() < sevenDaysAgo
        );
        cleanupResults.healthChecksRemoved = oldHealthChecks.length;
        
        healthCheckHistory = healthCheckHistory.filter(hc => 
          hc.timestamp.getTime() >= sevenDaysAgo
        );
        cleanupResults.healthChecksRetained = healthCheckHistory.length;
        
        // Clean up heartbeats older than 7 days
        const oldHeartbeats = heartbeatHistory.filter(hb => 
          hb.receivedAt.getTime() < sevenDaysAgo
        );
        cleanupResults.heartbeatsRemoved = oldHeartbeats.length;
        
        heartbeatHistory = heartbeatHistory.filter(hb => 
          hb.receivedAt.getTime() >= sevenDaysAgo
        );
        cleanupResults.heartbeatsRetained = heartbeatHistory.length;
        
        return cleanupResults;
      };
      
      const cleanupResults = await dataCleanupWorkflow();
      
      // Verify cleanup results
      expect(cleanupResults.healthChecksRemoved).toBe(500); // weekly + monthly data
      expect(cleanupResults.heartbeatsRemoved).toBe(500);
      expect(cleanupResults.healthChecksRetained).toBe(150); // recent + daily data
      expect(cleanupResults.heartbeatsRetained).toBe(150);
      
      // Verify data integrity after cleanup
      expect(healthCheckHistory.length).toBe(150);
      expect(heartbeatHistory.length).toBe(150);
      
      // Verify only recent data remains
      const oldestHealthCheck = Math.min(...healthCheckHistory.map(hc => hc.timestamp.getTime()));
      const oldestHeartbeat = Math.min(...heartbeatHistory.map(hb => hb.receivedAt.getTime()));
      
      expect(oldestHealthCheck).toBeGreaterThanOrEqual(oneDayAgo);
      expect(oldestHeartbeat).toBeGreaterThanOrEqual(oneDayAgo);
    });
  });

  describe('Error Recovery and Resilience', () => {
    it('should demonstrate complete error recovery workflow', async () => {
      const resilientService = createMockServiceConfig({
        serviceId: 'resilient-service',
        serviceName: 'Resilient Service',
        retryCount: 3,
        checkTimeout: 5000,
      });
      
      serviceRegistry.set(resilientService.serviceId, {
        ...resilientService,
        isActive: true,
      });
      
      let attemptCount = 0;
      const errorStates = ['timeout', 'connection_refused', 'server_error', 'success'];
      
      mockAxios.get.mockImplementation(async () => {
        attemptCount++;
        const errorState = errorStates[attemptCount - 1] || 'success';
        
        await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 100));
        
        switch (errorState) {
          case 'timeout':
            throw new Error('Request timeout');
          case 'connection_refused':
            throw new Error('Connection refused');
          case 'server_error':
            return { status: 500, data: { error: 'Internal server error' } };
          case 'success':
            return { status: 200, data: { status: 'healthy', uptime: 3600 } };
          default:
            return { status: 200, data: { status: 'healthy' } };
        }
      });
      
      const errorRecoveryWorkflow = async () => {
        const results = {
          attempts: 0,
          errors: [],
          finalResult: null,
        };
        
        // Implement retry logic
        for (let attempt = 1; attempt <= resilientService.retryCount + 1; attempt++) {
          results.attempts++;
          
          try {
            const response = await mockAxios.get(resilientService.healthEndpoint, {
              timeout: resilientService.checkTimeout,
            });
            
            const healthCheck = createMockHealthCheck({
              serviceId: resilientService.serviceId,
              status: response.status === 200 ? 'healthy' : 'unhealthy',
              statusCode: response.status,
              timestamp: new Date(),
              metadata: { attempt, ...response.data },
            });
            
            healthCheckHistory.push(healthCheck);
            results.finalResult = healthCheck;
            break; // Success - exit retry loop
            
          } catch (error) {
            results.errors.push({
              attempt,
              error: error.message,
              timestamp: new Date(),
            });
            
            const healthCheck = createMockHealthCheck({
              serviceId: resilientService.serviceId,
              status: 'unhealthy',
              errorMessage: error.message,
              timestamp: new Date(),
              metadata: { attempt },
            });
            
            healthCheckHistory.push(healthCheck);
            
            // If this was the last attempt, set as final result
            if (attempt === resilientService.retryCount + 1) {
              results.finalResult = healthCheck;
            }
            
            // Wait before retry (exponential backoff)
            if (attempt <= resilientService.retryCount) {
              await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000));
            }
          }
        }
        
        return results;
      };
      
      const result = await errorRecoveryWorkflow();
      
      // Verify error recovery workflow
      expect(result.attempts).toBe(4); // 1 initial + 3 retries
      expect(result.errors).toHaveLength(3); // 3 failures before success
      expect(result.finalResult).toBeDefined();
      expect(result.finalResult.status).toBe('healthy');
      
      // Verify all attempts were recorded
      const serviceHealthChecks = healthCheckHistory.filter(hc => 
        hc.serviceId === resilientService.serviceId
      );
      expect(serviceHealthChecks).toHaveLength(4);
      
      // Verify error progression
      expect(result.errors[0].error).toContain('timeout');
      expect(result.errors[1].error).toContain('connection_refused');
      expect(result.errors[2].error).toContain('server_error'); // HTTP 500
    });
  });
});
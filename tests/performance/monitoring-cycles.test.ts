/**
 * Monitoring Cycle Performance Tests
 * Tests the performance of monitoring cycles under various loads and conditions
 */

import { EventEmitter } from 'events';
import {
  createMockServiceConfig,
  createMockHealthCheck,
  MockMemoryMonitor,
  createLoadTestScenarios,
} from '../utils/mocks';
import {
  PERFORMANCE_SCENARIOS,
  TEST_SERVICES,
} from '../utils/fixtures';

// Mock axios for HTTP health checks
jest.mock('axios', () => ({
  get: jest.fn(),
  defaults: { timeout: 5000 },
}));

describe('Monitoring Cycle Performance Tests', () => {
  let mockAxios: any;
  let memoryMonitor: MockMemoryMonitor;
  let performanceMetrics: {
    cycleCount: number;
    totalDuration: number;
    avgCycleTime: number;
    peakMemoryUsage: number;
    errorCount: number;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockAxios = require('axios');
    memoryMonitor = new MockMemoryMonitor();
    
    performanceMetrics = {
      cycleCount: 0,
      totalDuration: 0,
      avgCycleTime: 0,
      peakMemoryUsage: 0,
      errorCount: 0,
    };
  });

  describe('Single Monitoring Cycle Performance', () => {
    it('should complete a standard monitoring cycle within performance thresholds', async () => {
      const services = TEST_SERVICES.slice(0, 5); // Test with 5 services
      
      // Mock successful HTTP responses
      mockAxios.get.mockResolvedValue({
        status: 200,
        data: { status: 'healthy', uptime: 3600 }
      });
      
      const monitoringCycle = async (): Promise<{
        duration: number;
        servicesChecked: number;
        memoryUsage: number;
      }> => {
        const startTime = Date.now();
        const initialMemory = process.memoryUsage().heapUsed;
        
        // Simulate concurrent health checks
        const healthCheckPromises = services.map(async (service, index) => {
          // Add realistic delay variation
          const delay = 100 + Math.random() * 200; // 100-300ms
          await new Promise(resolve => setTimeout(resolve, delay));
          
          try {
            const response = await mockAxios.get(service.healthEndpoint, {
              timeout: service.checkTimeout || 5000,
            });
            
            return createMockHealthCheck({
              serviceId: service.serviceId,
              status: response.status === 200 ? 'healthy' : 'unhealthy',
              responseTime: delay,
              statusCode: response.status,
            });
          } catch (error) {
            performanceMetrics.errorCount++;
            return createMockHealthCheck({
              serviceId: service.serviceId,
              status: 'unhealthy',
              responseTime: delay,
              errorMessage: error.message,
            });
          }
        });
        
        const results = await Promise.allSettled(healthCheckPromises);
        const endTime = Date.now();
        const finalMemory = process.memoryUsage().heapUsed;
        
        return {
          duration: endTime - startTime,
          servicesChecked: results.filter(r => r.status === 'fulfilled').length,
          memoryUsage: finalMemory - initialMemory,
        };
      };
      
      const result = await monitoringCycle();
      
      // Performance assertions
      expect(result.duration).toBeLessThan(PERFORMANCE_SCENARIOS.baselineMetrics.dbOperationTime * services.length * 20); // Reasonable time per service
      expect(result.servicesChecked).toBe(services.length);
      expect(result.memoryUsage).toBeLessThan(10 * 1024 * 1024); // Less than 10MB per cycle
      
      // Verify HTTP calls were made
      expect(mockAxios.get).toHaveBeenCalledTimes(services.length);
    });

    it('should handle large numbers of services efficiently', async () => {
      const largeServiceCount = 50;
      const services = Array.from({ length: largeServiceCount }, (_, i) => 
        createMockServiceConfig({
          serviceId: `service-${i}`,
          serviceName: `Service ${i}`,
          healthEndpoint: `https://service-${i}.example.com/health`,
          checkTimeout: 5000,
        })
      );
      
      // Mock variable response times to simulate realistic conditions
      mockAxios.get.mockImplementation(async (url: string) => {
        const responseTime = 50 + Math.random() * 500; // 50-550ms
        await new Promise(resolve => setTimeout(resolve, responseTime));
        
        // 90% success rate
        if (Math.random() > 0.1) {
          return {
            status: 200,
            data: { status: 'healthy', uptime: 3600, responseTime }
          };
        } else {
          throw new Error('Service unavailable');
        }
      });
      
      const largeScaleMonitoring = async () => {
        const startTime = Date.now();
        
        // Process services in batches to simulate real-world patterns
        const batchSize = 10;
        const batches = Math.ceil(services.length / batchSize);
        const allResults = [];
        
        for (let batch = 0; batch < batches; batch++) {
          const batchStart = batch * batchSize;
          const batchEnd = Math.min(batchStart + batchSize, services.length);
          const batchServices = services.slice(batchStart, batchEnd);
          
          const batchPromises = batchServices.map(async (service) => {
            try {
              const response = await mockAxios.get(service.healthEndpoint);
              return { success: true, service: service.serviceId, response };
            } catch (error) {
              return { success: false, service: service.serviceId, error: error.message };
            }
          });
          
          const batchResults = await Promise.allSettled(batchPromises);
          allResults.push(...batchResults);
          
          // Small delay between batches
          if (batch < batches - 1) {
            await new Promise(resolve => setTimeout(resolve, 50));
          }
        }
        
        const endTime = Date.now();
        return {
          duration: endTime - startTime,
          totalServices: services.length,
          results: allResults,
        };
      };
      
      const result = await largeScaleMonitoring();
      const successful = result.results.filter(r => 
        r.status === 'fulfilled' && (r.value as any).success
      ).length;
      
      expect(result.duration).toBeLessThan(60000); // Should complete within 1 minute
      expect(successful).toBeGreaterThanOrEqual(largeServiceCount * 0.85); // 85% success rate
      expect(mockAxios.get).toHaveBeenCalledTimes(largeServiceCount);
    });

    it('should maintain performance consistency across multiple cycles', async () => {
      const cycleCount = 10;
      const services = TEST_SERVICES.slice(0, 3); // Small set for rapid cycling
      const cycleDurations: number[] = [];
      
      // Mock consistent responses
      mockAxios.get.mockResolvedValue({
        status: 200,
        data: { status: 'healthy' }
      });
      
      const consistencyTest = async () => {
        for (let cycle = 0; cycle < cycleCount; cycle++) {
          const cycleStart = Date.now();
          
          // Simulate monitoring cycle
          const promises = services.map(service => 
            mockAxios.get(service.healthEndpoint)
          );
          
          await Promise.all(promises);
          
          const cycleDuration = Date.now() - cycleStart;
          cycleDurations.push(cycleDuration);
          
          performanceMetrics.cycleCount++;
          performanceMetrics.totalDuration += cycleDuration;
          
          // Memory sampling
          memoryMonitor.sample();
        }
      };
      
      await consistencyTest();
      
      performanceMetrics.avgCycleTime = performanceMetrics.totalDuration / performanceMetrics.cycleCount;
      
      // Calculate variance in cycle times
      const avgDuration = cycleDurations.reduce((a, b) => a + b, 0) / cycleDurations.length;
      const variance = cycleDurations.reduce((sum, duration) => {
        return sum + Math.pow(duration - avgDuration, 2);
      }, 0) / cycleDurations.length;
      const standardDeviation = Math.sqrt(variance);
      
      // Performance consistency assertions
      expect(performanceMetrics.avgCycleTime).toBeLessThan(1000); // Average under 1 second
      expect(standardDeviation).toBeLessThan(avgDuration * 0.3); // Max 30% variance
      expect(memoryMonitor.getGrowthRate()).toBeLessThan(1024 * 1024); // Less than 1MB growth per cycle
    });
  });

  describe('Error Handling Performance', () => {
    it('should handle service timeouts efficiently', async () => {
      const services = TEST_SERVICES.slice(0, 5);
      const timeoutDuration = 2000; // 2 seconds
      
      // Mock timeout scenarios
      mockAxios.get.mockImplementation(async (url: string, config: any) => {
        const serviceIndex = services.findIndex(s => s.healthEndpoint === url);
        
        // Make every other service timeout
        if (serviceIndex % 2 === 0) {
          await new Promise(resolve => setTimeout(resolve, timeoutDuration + 100));
          throw new Error(`timeout of ${timeoutDuration}ms exceeded`);
        } else {
          await new Promise(resolve => setTimeout(resolve, 100));
          return { status: 200, data: { status: 'healthy' } };
        }
      });
      
      const timeoutHandlingTest = async () => {
        const startTime = Date.now();
        
        const serviceChecks = services.map(async (service) => {
          try {
            const response = await mockAxios.get(service.healthEndpoint, {
              timeout: timeoutDuration,
            });
            return { service: service.serviceId, success: true, response };
          } catch (error) {
            return { service: service.serviceId, success: false, error: error.message };
          }
        });
        
        const results = await Promise.allSettled(serviceChecks);
        const endTime = Date.now();
        
        return {
          duration: endTime - startTime,
          results,
        };
      };
      
      const result = await timeoutHandlingTest();
      
      const timeouts = result.results.filter(r => 
        r.status === 'fulfilled' && 
        !(r.value as any).success && 
        (r.value as any).error.includes('timeout')
      );
      
      const successful = result.results.filter(r => 
        r.status === 'fulfilled' && (r.value as any).success
      );
      
      // Should handle timeouts without blocking other requests
      expect(timeouts.length).toBe(3); // Every other service (0, 2, 4)
      expect(successful.length).toBe(2); // Services 1, 3
      expect(result.duration).toBeLessThan(timeoutDuration + 500); // Concurrent processing
    });

    it('should recover quickly from network errors', async () => {
      const services = [createMockServiceConfig({ serviceId: 'error-recovery-test' })];
      const recoveryAttempts = 5;
      const recoveryTimes: number[] = [];
      
      let attemptCount = 0;
      
      mockAxios.get.mockImplementation(async () => {
        attemptCount++;
        
        // Fail first 3 attempts, succeed on 4th and 5th
        if (attemptCount <= 3) {
          throw new Error('Network error');
        } else {
          return { status: 200, data: { status: 'healthy' } };
        }
      });
      
      const errorRecoveryTest = async () => {
        for (let attempt = 1; attempt <= recoveryAttempts; attempt++) {
          const attemptStart = Date.now();
          
          try {
            await mockAxios.get(services[0].healthEndpoint);
            const recoveryTime = Date.now() - attemptStart;
            recoveryTimes.push(recoveryTime);
          } catch (error) {
            const failureTime = Date.now() - attemptStart;
            recoveryTimes.push(failureTime);
          }
          
          // Small delay between attempts
          if (attempt < recoveryAttempts) {
            await new Promise(resolve => setTimeout(resolve, 100));
          }
        }
      };
      
      await errorRecoveryTest();
      
      // Recovery performance assertions
      expect(recoveryTimes).toHaveLength(recoveryAttempts);
      expect(recoveryTimes[3]).toBeLessThan(500); // 4th attempt (first success) should be fast
      expect(recoveryTimes[4]).toBeLessThan(500); // 5th attempt (second success) should be fast
      expect(mockAxios.get).toHaveBeenCalledTimes(recoveryAttempts);
    });
  });

  describe('Memory and Resource Management', () => {
    it('should maintain stable memory usage during continuous monitoring', async () => {
      const continuousMonitoringDuration = 10000; // 10 seconds
      const monitoringInterval = 500; // Every 500ms
      const expectedCycles = continuousMonitoringDuration / monitoringInterval;
      
      const services = [
        createMockServiceConfig({ serviceId: 'continuous-1' }),
        createMockServiceConfig({ serviceId: 'continuous-2' }),
      ];
      
      mockAxios.get.mockResolvedValue({
        status: 200,
        data: { status: 'healthy' }
      });
      
      let cycleCount = 0;
      const memoryReadings: number[] = [];
      
      const continuousMonitoring = (): Promise<void> => {
        return new Promise((resolve) => {
          const interval = setInterval(async () => {
            cycleCount++;
            
            // Perform monitoring cycle
            const promises = services.map(service => 
              mockAxios.get(service.healthEndpoint)
            );
            
            await Promise.allSettled(promises);
            
            // Sample memory every few cycles
            if (cycleCount % 3 === 0) {
              const memoryUsage = process.memoryUsage().heapUsed;
              memoryReadings.push(memoryUsage);
              memoryMonitor.sample();
            }
            
            if (cycleCount >= expectedCycles) {
              clearInterval(interval);
              resolve();
            }
          }, monitoringInterval);
        });
      };
      
      const initialMemory = process.memoryUsage().heapUsed;
      await continuousMonitoring();
      const finalMemory = process.memoryUsage().heapUsed;
      
      const memoryGrowth = finalMemory - initialMemory;
      const maxMemoryUsage = Math.max(...memoryReadings);
      const avgMemoryUsage = memoryReadings.reduce((a, b) => a + b, 0) / memoryReadings.length;
      
      // Memory stability assertions
      expect(cycleCount).toBeGreaterThanOrEqual(expectedCycles * 0.9);
      expect(memoryGrowth).toBeLessThan(20 * 1024 * 1024); // Less than 20MB total growth
      expect(memoryMonitor.getGrowthRate()).toBeLessThan(2 * 1024 * 1024); // Less than 2MB per cycle
      expect(maxMemoryUsage - avgMemoryUsage).toBeLessThan(10 * 1024 * 1024); // Stable usage
    });

    it('should efficiently clean up resources after cycles', async () => {
      const cleanupTestCycles = 20;
      const servicesPerCycle = 10;
      const resourceTracking = {
        beforeCleanup: 0,
        afterCleanup: 0,
        activePromises: 0,
      };
      
      mockAxios.get.mockImplementation(async (url: string) => {
        resourceTracking.activePromises++;
        await new Promise(resolve => setTimeout(resolve, 50 + Math.random() * 100));
        resourceTracking.activePromises--;
        return { status: 200, data: { status: 'healthy' } };
      });
      
      const resourceCleanupTest = async () => {
        for (let cycle = 0; cycle < cleanupTestCycles; cycle++) {
          const services = Array.from({ length: servicesPerCycle }, (_, i) =>
            createMockServiceConfig({
              serviceId: `cleanup-test-${cycle}-${i}`,
              healthEndpoint: `https://service-${cycle}-${i}.test/health`,
            })
          );
          
          resourceTracking.beforeCleanup = process.memoryUsage().heapUsed;
          
          // Create monitoring cycle with explicit cleanup
          const promises = services.map(service => 
            mockAxios.get(service.healthEndpoint)
          );
          
          const results = await Promise.allSettled(promises);
          
          // Simulate cleanup operations
          results.forEach(result => {
            if (result.status === 'fulfilled') {
              // Simulate processing result
              const data = result.value;
              expect(data).toBeDefined();
            }
          });
          
          // Force garbage collection if available
          if (global.gc) {
            global.gc();
          }
          
          resourceTracking.afterCleanup = process.memoryUsage().heapUsed;
          
          // Small delay between cycles
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };
      
      await resourceCleanupTest();
      
      // Resource cleanup assertions
      expect(resourceTracking.activePromises).toBe(0); // All promises resolved
      expect(mockAxios.get).toHaveBeenCalledTimes(cleanupTestCycles * servicesPerCycle);
      
      // Memory should not grow excessively
      const memoryDelta = resourceTracking.afterCleanup - resourceTracking.beforeCleanup;
      expect(Math.abs(memoryDelta)).toBeLessThan(5 * 1024 * 1024); // Less than 5MB difference
    });
  });

  describe('Concurrent Monitoring Performance', () => {
    it('should handle multiple monitoring instances efficiently', async () => {
      const instanceCount = 5;
      const servicesPerInstance = 3;
      const totalServices = instanceCount * servicesPerInstance;
      
      mockAxios.get.mockImplementation(async (url: string) => {
        // Simulate realistic response times with some variation
        const baseDelay = 100;
        const variation = Math.random() * 200;
        await new Promise(resolve => setTimeout(resolve, baseDelay + variation));
        
        return {
          status: 200,
          data: { status: 'healthy', url }
        };
      });
      
      const concurrentMonitoringTest = async () => {
        const instances = Array.from({ length: instanceCount }, (_, instanceId) => {
          const services = Array.from({ length: servicesPerInstance }, (_, serviceId) =>
            createMockServiceConfig({
              serviceId: `instance-${instanceId}-service-${serviceId}`,
              healthEndpoint: `https://instance-${instanceId}-service-${serviceId}.test/health`,
            })
          );
          
          // Each instance runs its own monitoring cycle
          return Promise.all(
            services.map(service => mockAxios.get(service.healthEndpoint))
          );
        });
        
        const startTime = Date.now();
        const results = await Promise.allSettled(instances);
        const endTime = Date.now();
        
        return {
          duration: endTime - startTime,
          results,
          instancesCompleted: results.filter(r => r.status === 'fulfilled').length,
        };
      };
      
      const result = await concurrentMonitoringTest();
      
      // Concurrent performance assertions
      expect(result.instancesCompleted).toBe(instanceCount);
      expect(result.duration).toBeLessThan(5000); // Should complete within 5 seconds
      expect(mockAxios.get).toHaveBeenCalledTimes(totalServices);
      
      // Verify concurrent execution efficiency (should be faster than sequential)
      const sequentialEstimate = totalServices * 200; // Estimate for sequential execution
      expect(result.duration).toBeLessThan(sequentialEstimate * 0.7); // At least 30% faster
    });
  });
});
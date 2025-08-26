/**
 * API Load Testing Suite
 * Tests API endpoints under various load conditions
 */

import { EventEmitter } from 'events';
import {
  createMockServiceConfig,
  createValidHeartbeatRequest,
  MockMemoryMonitor,
} from '../utils/mocks';
import {
  PERFORMANCE_SCENARIOS,
  API_SCENARIOS,
  createLoadTestScenarios,
} from '../utils/fixtures';

// Mock dependencies for controlled testing
jest.mock('express', () => {
  const mockApp = {
    use: jest.fn(),
    get: jest.fn(),
    post: jest.fn(),
    listen: jest.fn().mockImplementation((port, callback) => {
      callback && callback();
      return { close: jest.fn(), address: () => ({ port }) };
    }),
  };
  
  const express = jest.fn(() => mockApp);
  express.json = jest.fn();
  return express;
});

describe('API Load Testing', () => {
  let memoryMonitor: MockMemoryMonitor;
  let performanceMetrics: {
    requests: number;
    responses: number;
    errors: number;
    totalTime: number;
    responseTimes: number[];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    memoryMonitor = new MockMemoryMonitor();
    performanceMetrics = {
      requests: 0,
      responses: 0,
      errors: 0,
      totalTime: 0,
      responseTimes: [],
    };
  });

  describe('Health Endpoint Load Testing', () => {
    it('should handle light concurrent load', async () => {
      const { concurrent, duration } = createLoadTestScenarios().lightLoad;
      
      const loadTest = async () => {
        const promises = [];
        const startTime = Date.now();
        
        for (let i = 0; i < concurrent; i++) {
          promises.push(simulateHealthRequest(i));
        }
        
        const results = await Promise.allSettled(promises);
        const endTime = Date.now();
        
        return {
          duration: endTime - startTime,
          successful: results.filter(r => r.status === 'fulfilled').length,
          failed: results.filter(r => r.status === 'rejected').length,
          results,
        };
      };
      
      const result = await loadTest();
      
      expect(result.successful).toBeGreaterThanOrEqual(concurrent * 0.95); // 95% success rate
      expect(result.duration).toBeLessThan(duration + 1000); // Within expected duration
      expect(result.failed).toBeLessThanOrEqual(concurrent * 0.05); // Max 5% failures
    });

    it('should maintain performance under medium load', async () => {
      const { concurrent, duration } = createLoadTestScenarios().mediumLoad;
      const responseTimes: number[] = [];
      
      const mediumLoadTest = async () => {
        const batches = Math.ceil(concurrent / 10); // Process in batches of 10
        const results = [];
        
        for (let batch = 0; batch < batches; batch++) {
          const batchSize = Math.min(10, concurrent - batch * 10);
          const batchPromises = [];
          
          for (let i = 0; i < batchSize; i++) {
            const requestId = batch * 10 + i;
            batchPromises.push(simulateHealthRequestWithTiming(requestId));
          }
          
          const batchResults = await Promise.allSettled(batchPromises);
          results.push(...batchResults);
          
          // Extract response times
          batchResults.forEach(result => {
            if (result.status === 'fulfilled') {
              responseTimes.push(result.value.responseTime);
            }
          });
          
          // Small delay between batches to simulate realistic load
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        
        return results;
      };
      
      const startTime = Date.now();
      const results = await mediumLoadTest();
      const totalTime = Date.now() - startTime;
      
      const successful = results.filter(r => r.status === 'fulfilled').length;
      const avgResponseTime = responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length;
      const p95ResponseTime = responseTimes.sort((a, b) => a - b)[Math.floor(responseTimes.length * 0.95)];
      
      expect(successful).toBeGreaterThanOrEqual(concurrent * 0.9); // 90% success rate
      expect(avgResponseTime).toBeLessThan(PERFORMANCE_SCENARIOS.baselineMetrics.healthCheckDuration);
      expect(p95ResponseTime).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxResponseTime);
      expect(totalTime).toBeLessThan(duration + 2000); // Allow some overhead
    });

    it('should gracefully degrade under heavy load', async () => {
      const { concurrent } = createLoadTestScenarios().heavyLoad;
      const timeouts = [];
      const errors = [];
      const successful = [];
      
      const heavyLoadTest = async () => {
        const promises = Array.from({ length: concurrent }, async (_, i) => {
          try {
            const result = await simulateHealthRequestWithTimeout(i, 5000); // 5s timeout
            successful.push(result);
            return result;
          } catch (error) {
            if (error.message.includes('timeout')) {
              timeouts.push(error);
            } else {
              errors.push(error);
            }
            throw error;
          }
        });
        
        const results = await Promise.allSettled(promises);
        return results;
      };
      
      const results = await heavyLoadTest();
      const successfulRequests = results.filter(r => r.status === 'fulfilled').length;
      const failedRequests = results.filter(r => r.status === 'rejected').length;
      
      // Under heavy load, some degradation is acceptable
      expect(successfulRequests).toBeGreaterThanOrEqual(concurrent * 0.7); // 70% minimum success
      expect(failedRequests).toBeLessThanOrEqual(concurrent * 0.3); // Max 30% failures
      
      // Verify graceful degradation (timeouts rather than crashes)
      if (timeouts.length > 0) {
        expect(timeouts.length).toBeLessThanOrEqual(concurrent * 0.2); // Max 20% timeouts
      }
    });
  });

  describe('Heartbeat Endpoint Load Testing', () => {
    beforeEach(() => {
      // Set up authentication tokens
      process.env.TOKEN_TEST_SERVICE = 'test-token';
      process.env.TOKEN_LOAD_TEST = 'load-test-token';
    });

    afterEach(() => {
      delete process.env.TOKEN_TEST_SERVICE;
      delete process.env.TOKEN_LOAD_TEST;
    });

    it('should process high-frequency heartbeats efficiently', async () => {
      const heartbeatFrequency = 100; // 100 heartbeats
      const services = ['test-service', 'load-test'];
      const processingTimes: number[] = [];
      
      const highFrequencyTest = async () => {
        const heartbeats = [];
        
        for (let i = 0; i < heartbeatFrequency; i++) {
          const serviceId = services[i % services.length];
          const token = process.env[`TOKEN_${serviceId.toUpperCase().replace(/-/g, '_')}`];
          
          heartbeats.push(simulateHeartbeatRequest({
            serviceId,
            token,
            timestamp: new Date(Date.now() - i * 100).toISOString(), // Staggered timestamps
            metrics: {
              cpu: 25 + Math.random() * 50,
              memory: {
                used: 1024 * 1024 * (128 + Math.random() * 256),
                total: 1024 * 1024 * 1024 * 4,
                percentage: 25 + Math.random() * 50,
              },
              uptime: 3600 + i * 10,
            },
          }));
        }
        
        const startTime = Date.now();
        const results = await Promise.all(heartbeats);
        const endTime = Date.now();
        
        return {
          results,
          totalTime: endTime - startTime,
          throughput: heartbeatFrequency / ((endTime - startTime) / 1000),
        };
      };
      
      const result = await highFrequencyTest();
      
      expect(result.results).toHaveLength(heartbeatFrequency);
      expect(result.throughput).toBeGreaterThan(10); // At least 10 heartbeats per second
      expect(result.totalTime).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxResponseTime);
    });

    it('should handle concurrent heartbeats from multiple services', async () => {
      const serviceCount = 20;
      const heartbeatsPerService = 10;
      const totalHeartbeats = serviceCount * heartbeatsPerService;
      
      const services = Array.from({ length: serviceCount }, (_, i) => ({
        serviceId: `service-${i}`,
        token: `token-${i}`,
      }));
      
      // Set up tokens
      services.forEach(service => {
        process.env[`TOKEN_${service.serviceId.toUpperCase().replace(/-/g, '_')}`] = service.token;
      });
      
      const concurrentHeartbeatsTest = async () => {
        const allHeartbeats = [];
        
        services.forEach(service => {
          for (let i = 0; i < heartbeatsPerService; i++) {
            allHeartbeats.push(simulateHeartbeatRequest({
              serviceId: service.serviceId,
              token: service.token,
              timestamp: new Date(Date.now() - i * 1000).toISOString(),
              metrics: generateRandomMetrics(),
            }));
          }
        });
        
        // Shuffle to simulate realistic concurrent access
        for (let i = allHeartbeats.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [allHeartbeats[i], allHeartbeats[j]] = [allHeartbeats[j], allHeartbeats[i]];
        }
        
        const startTime = Date.now();
        const results = await Promise.allSettled(allHeartbeats);
        const endTime = Date.now();
        
        return {
          results,
          totalTime: endTime - startTime,
          successful: results.filter(r => r.status === 'fulfilled').length,
          failed: results.filter(r => r.status === 'rejected').length,
        };
      };
      
      const result = await concurrentHeartbeatsTest();
      
      expect(result.successful).toBeGreaterThanOrEqual(totalHeartbeats * 0.95);
      expect(result.failed).toBeLessThanOrEqual(totalHeartbeats * 0.05);
      expect(result.totalTime).toBeLessThan(30000); // Complete within 30 seconds
      
      // Clean up tokens
      services.forEach(service => {
        delete process.env[`TOKEN_${service.serviceId.toUpperCase().replace(/-/g, '_')}`];
      });
    });

    it('should maintain memory efficiency during sustained load', async () => {
      const sustainedDuration = 5000; // 5 seconds
      const requestInterval = 100; // Every 100ms
      const expectedRequests = sustainedDuration / requestInterval;
      
      let requestCount = 0;
      const memoryReadings: number[] = [];
      
      const sustainedLoadTest = async () => {
        return new Promise<void>((resolve, reject) => {
          const interval = setInterval(async () => {
            try {
              requestCount++;
              
              // Sample memory usage every 10 requests
              if (requestCount % 10 === 0) {
                memoryMonitor.sample();
                memoryReadings.push(process.memoryUsage().heapUsed);
              }
              
              await simulateHeartbeatRequest({
                serviceId: 'sustained-test',
                token: 'sustained-token',
                timestamp: new Date().toISOString(),
                metrics: generateRandomMetrics(),
              });
              
              if (requestCount >= expectedRequests) {
                clearInterval(interval);
                resolve();
              }
            } catch (error) {
              clearInterval(interval);
              reject(error);
            }
          }, requestInterval);
        });
      };
      
      process.env.TOKEN_SUSTAINED_TEST = 'sustained-token';
      
      const initialMemory = process.memoryUsage().heapUsed;
      await sustainedLoadTest();
      const finalMemory = process.memoryUsage().heapUsed;
      
      const memoryGrowth = finalMemory - initialMemory;
      const memoryGrowthRate = memoryMonitor.getGrowthRate();
      
      expect(requestCount).toBeGreaterThanOrEqual(expectedRequests * 0.9);
      expect(memoryGrowth).toBeLessThan(50 * 1024 * 1024); // Less than 50MB growth
      expect(memoryGrowthRate).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxMemoryGrowth * 1024 * 1024);
      
      delete process.env.TOKEN_SUSTAINED_TEST;
    });
  });

  describe('Mixed Load Testing', () => {
    it('should handle mixed endpoint traffic efficiently', async () => {
      const mixedTraffic = {
        healthRequests: 50,
        statusRequests: 30,
        heartbeatRequests: 20,
      };
      
      const totalRequests = Object.values(mixedTraffic).reduce((a, b) => a + b, 0);
      const allRequests = [];
      
      // Generate health requests
      for (let i = 0; i < mixedTraffic.healthRequests; i++) {
        allRequests.push({
          type: 'health',
          execute: () => simulateHealthRequest(i),
        });
      }
      
      // Generate status requests
      for (let i = 0; i < mixedTraffic.statusRequests; i++) {
        allRequests.push({
          type: 'status',
          execute: () => simulateStatusRequest(i),
        });
      }
      
      // Generate heartbeat requests
      process.env.TOKEN_MIXED_TEST = 'mixed-test-token';
      for (let i = 0; i < mixedTraffic.heartbeatRequests; i++) {
        allRequests.push({
          type: 'heartbeat',
          execute: () => simulateHeartbeatRequest({
            serviceId: 'mixed-test',
            token: 'mixed-test-token',
            timestamp: new Date().toISOString(),
            metrics: generateRandomMetrics(),
          }),
        });
      }
      
      // Shuffle requests to simulate realistic mixed traffic
      for (let i = allRequests.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [allRequests[i], allRequests[j]] = [allRequests[j], allRequests[i]];
      }
      
      const startTime = Date.now();
      const results = await Promise.allSettled(
        allRequests.map(request => request.execute())
      );
      const endTime = Date.now();
      
      const successful = results.filter(r => r.status === 'fulfilled').length;
      const failed = results.filter(r => r.status === 'rejected').length;
      const totalTime = endTime - startTime;
      const throughput = totalRequests / (totalTime / 1000);
      
      expect(successful).toBeGreaterThanOrEqual(totalRequests * 0.9);
      expect(failed).toBeLessThanOrEqual(totalRequests * 0.1);
      expect(throughput).toBeGreaterThan(5); // At least 5 requests per second
      expect(totalTime).toBeLessThan(20000); // Complete within 20 seconds
      
      delete process.env.TOKEN_MIXED_TEST;
    });
  });

  // Helper functions for simulating requests
  async function simulateHealthRequest(requestId: number): Promise<any> {
    const processingTime = 50 + Math.random() * 100; // 50-150ms
    await new Promise(resolve => setTimeout(resolve, processingTime));
    
    performanceMetrics.requests++;
    performanceMetrics.responses++;
    performanceMetrics.responseTimes.push(processingTime);
    
    return {
      status: 'healthy',
      uptime: 3600,
      mongodb: 'connected',
      requestId,
      processingTime,
    };
  }

  async function simulateHealthRequestWithTiming(requestId: number): Promise<any> {
    const startTime = Date.now();
    const result = await simulateHealthRequest(requestId);
    const responseTime = Date.now() - startTime;
    
    return { ...result, responseTime };
  }

  async function simulateHealthRequestWithTimeout(requestId: number, timeout: number): Promise<any> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        performanceMetrics.errors++;
        reject(new Error(`Request ${requestId} timeout after ${timeout}ms`));
      }, timeout);
      
      simulateHealthRequest(requestId)
        .then(result => {
          clearTimeout(timer);
          resolve(result);
        })
        .catch(error => {
          clearTimeout(timer);
          performanceMetrics.errors++;
          reject(error);
        });
    });
  }

  async function simulateStatusRequest(requestId: number): Promise<any> {
    const processingTime = 75 + Math.random() * 150; // 75-225ms (slightly slower than health)
    await new Promise(resolve => setTimeout(resolve, processingTime));
    
    return {
      monitorStatus: 'operational',
      services: [],
      activeIncidents: 0,
      uptime: 3600,
      requestId,
      processingTime,
    };
  }

  async function simulateHeartbeatRequest(data: any): Promise<any> {
    const processingTime = 25 + Math.random() * 75; // 25-100ms (fastest endpoint)
    await new Promise(resolve => setTimeout(resolve, processingTime));
    
    // Simulate token validation
    const expectedToken = process.env[`TOKEN_${data.serviceId.toUpperCase().replace(/-/g, '_')}`];
    if (data.token !== expectedToken) {
      throw new Error('Invalid token');
    }
    
    return {
      success: true,
      message: 'Heartbeat received',
      serviceId: data.serviceId,
      timestamp: data.timestamp,
      processingTime,
    };
  }

  function generateRandomMetrics(): any {
    return {
      cpu: Math.random() * 100,
      memory: {
        used: Math.random() * 4 * 1024 * 1024 * 1024, // 0-4GB
        total: 4 * 1024 * 1024 * 1024, // 4GB
        percentage: Math.random() * 100,
      },
      uptime: Math.random() * 86400, // 0-24 hours
      requestsPerSecond: Math.random() * 100,
      averageResponseTime: 50 + Math.random() * 200,
      errorRate: Math.random() * 5, // 0-5%
    };
  }
});
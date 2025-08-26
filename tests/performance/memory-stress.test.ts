/**
 * Memory Stress and Resource Management Tests
 * Tests for memory leaks, resource cleanup, and long-running stability
 */

import { EventEmitter } from 'events';
import {
  MockMemoryMonitor,
  createMockServiceConfig,
  createMockHealthCheck,
  createMockHeartbeat,
} from '../utils/mocks';
import {
  PERFORMANCE_SCENARIOS,
  TEST_SERVICES,
} from '../utils/fixtures';

describe('Memory Stress and Resource Management', () => {
  let memoryMonitor: MockMemoryMonitor;
  let initialMemoryUsage: NodeJS.MemoryUsage;
  let resourceTracking: {
    openConnections: number;
    activeTimers: number;
    eventListeners: number;
    unclosedPromises: number;
  };

  beforeEach(() => {
    memoryMonitor = new MockMemoryMonitor();
    initialMemoryUsage = process.memoryUsage();
    resourceTracking = {
      openConnections: 0,
      activeTimers: 0,
      eventListeners: 0,
      unclosedPromises: 0,
    };
  });

  afterEach(() => {
    // Force garbage collection if available for accurate memory measurements
    if (global.gc) {
      global.gc();
    }
  });

  describe('Memory Leak Detection', () => {
    it('should not leak memory during repeated health check operations', async () => {
      const iterations = 1000;
      const memorySnapshots: number[] = [];
      const batchSize = 50; // Process in batches to avoid overwhelming the system
      
      for (let batch = 0; batch < iterations / batchSize; batch++) {
        // Create a batch of health check objects
        const healthChecks: any[] = [];
        
        for (let i = 0; i < batchSize; i++) {
          const healthCheck = createMockHealthCheck({
            serviceId: `leak-test-${batch}-${i}`,
            status: Math.random() > 0.2 ? 'healthy' : 'unhealthy',
            responseTime: Math.random() * 1000,
            timestamp: new Date(Date.now() - Math.random() * 3600000),
            metadata: {
              requestId: `req-${batch}-${i}`,
              serverInfo: {
                version: '1.0.0',
                instance: `i-${Math.random().toString(36).substr(2, 9)}`,
                uptime: Math.random() * 86400,
              },
              metrics: {
                cpu: Math.random() * 100,
                memory: Math.random() * 4096,
                connections: Math.floor(Math.random() * 1000),
              },
            },
          });
          
          healthChecks.push(healthCheck);
        }
        
        // Process the health checks (simulate real operations)
        const processedResults = healthChecks.map(hc => ({
          ...hc,
          processed: true,
          processedAt: Date.now(),
          summary: `${hc.serviceId}: ${hc.status} (${hc.responseTime}ms)`,
        }));
        
        // Simulate database operations
        await Promise.all(
          processedResults.map(async (result) => {
            // Simulate async database write
            await new Promise(resolve => setTimeout(resolve, 1));
            return { saved: true, id: result.serviceId };
          })
        );
        
        // Clear references to help garbage collection
        healthChecks.length = 0;
        processedResults.length = 0;
        
        // Sample memory every 5 batches
        if (batch % 5 === 0) {
          const currentMemory = process.memoryUsage().heapUsed;
          memorySnapshots.push(currentMemory);
          memoryMonitor.sample();
        }
        
        // Brief pause between batches
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      
      // Analyze memory growth
      const memoryGrowth = memorySnapshots[memorySnapshots.length - 1] - memorySnapshots[0];
      const avgGrowthPerBatch = memoryGrowth / (memorySnapshots.length - 1);
      const totalGrowthRate = memoryMonitor.getGrowthRate();
      
      // Memory leak assertions
      expect(memoryGrowth).toBeLessThan(50 * 1024 * 1024); // Less than 50MB total growth
      expect(avgGrowthPerBatch).toBeLessThan(1024 * 1024); // Less than 1MB per batch
      expect(totalGrowthRate).toBeLessThan(100 * 1024); // Less than 100KB per operation
      
      // Check for consistent memory usage (no exponential growth)
      const firstHalf = memorySnapshots.slice(0, Math.floor(memorySnapshots.length / 2));
      const secondHalf = memorySnapshots.slice(Math.floor(memorySnapshots.length / 2));
      
      const firstHalfAvg = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
      const secondHalfAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
      const growthRatio = secondHalfAvg / firstHalfAvg;
      
      expect(growthRatio).toBeLessThan(2); // Memory should not double between halves
    });

    it('should properly clean up heartbeat processing resources', async () => {
      const heartbeatBatches = 200;
      const heartbeatsPerBatch = 25;
      const memoryCheckpoints: number[] = [];
      
      for (let batch = 0; batch < heartbeatBatches; batch++) {
        const heartbeats: any[] = [];
        
        // Create heartbeat objects with realistic data
        for (let i = 0; i < heartbeatsPerBatch; i++) {
          const heartbeat = createMockHeartbeat({
            serviceId: `heartbeat-stress-${batch % 10}`, // Rotate service IDs
            timestamp: new Date(Date.now() - Math.random() * 300000), // Last 5 minutes
            metrics: {
              cpu: Math.random() * 100,
              memory: {
                used: Math.random() * 8 * 1024 * 1024 * 1024, // 0-8GB
                total: 8 * 1024 * 1024 * 1024, // 8GB
                percentage: Math.random() * 100,
              },
              uptime: Math.random() * 2592000, // Up to 30 days
              requestsPerSecond: Math.random() * 1000,
              averageResponseTime: 50 + Math.random() * 500,
              errorRate: Math.random() * 10,
              customMetrics: {
                queueDepth: Math.floor(Math.random() * 100),
                activeJobs: Math.floor(Math.random() * 50),
                cacheHitRate: Math.random(),
                dbConnectionPool: Math.floor(Math.random() * 20),
              },
            },
            metadata: {
              version: `1.${Math.floor(Math.random() * 10)}.${Math.floor(Math.random() * 10)}`,
              hostname: `worker-${Math.floor(Math.random() * 100)}`,
              region: ['us-east-1', 'us-west-2', 'eu-west-1'][Math.floor(Math.random() * 3)],
              tags: [`env:${['prod', 'staging', 'dev'][Math.floor(Math.random() * 3)]}`],
            },
          });
          
          heartbeats.push(heartbeat);
        }
        
        // Process heartbeats with resource-intensive operations
        const processingTasks = heartbeats.map(async (heartbeat) => {
          // Simulate processing
          const processing = {
            validation: heartbeat.metrics && heartbeat.timestamp,
            analysis: {
              healthScore: calculateHealthScore(heartbeat.metrics),
              anomalies: detectAnomalies(heartbeat.metrics),
              trends: analyzeTrends(heartbeat.serviceId, heartbeat.metrics),
            },
            storage: {
              key: `heartbeat:${heartbeat.serviceId}:${Date.now()}`,
              data: JSON.stringify(heartbeat),
              ttl: 3600,
            },
          };
          
          // Simulate async processing delay
          await new Promise(resolve => setTimeout(resolve, Math.random() * 5));
          
          return processing;
        });
        
        const results = await Promise.all(processingTasks);
        
        // Simulate cleanup operations
        results.forEach(result => {
          // Clear processing data
          delete result.analysis;
          delete result.storage;
        });
        
        // Clear arrays
        heartbeats.length = 0;
        results.length = 0;
        
        // Memory checkpoint every 20 batches
        if (batch % 20 === 0) {
          memoryCheckpoints.push(process.memoryUsage().heapUsed);
        }
        
        // Brief pause for garbage collection
        if (batch % 50 === 0) {
          await new Promise(resolve => setTimeout(resolve, 50));
          if (global.gc) global.gc();
        }
      }
      
      // Analyze memory stability
      const initialMemory = memoryCheckpoints[0];
      const finalMemory = memoryCheckpoints[memoryCheckpoints.length - 1];
      const totalGrowth = finalMemory - initialMemory;
      const maxMemory = Math.max(...memoryCheckpoints);
      const avgMemory = memoryCheckpoints.reduce((a, b) => a + b, 0) / memoryCheckpoints.length;
      
      // Resource cleanup assertions
      expect(totalGrowth).toBeLessThan(30 * 1024 * 1024); // Less than 30MB total growth
      expect(maxMemory - avgMemory).toBeLessThan(20 * 1024 * 1024); // Memory spikes under 20MB
      expect(finalMemory / initialMemory).toBeLessThan(1.5); // No more than 50% growth
    });

    it('should handle memory pressure gracefully', async () => {
      const pressureTestDuration = 5000; // 5 seconds
      const allocationSize = 1024 * 1024; // 1MB chunks
      const allocations: Buffer[] = [];
      let allocationCount = 0;
      let cleanupCount = 0;
      
      const memoryPressureTest = new Promise<void>((resolve) => {
        const pressureInterval = setInterval(() => {
          try {
            // Allocate memory chunks
            const buffer = Buffer.alloc(allocationSize);
            buffer.fill(Math.floor(Math.random() * 256));
            allocations.push(buffer);
            allocationCount++;
            
            // Clean up older allocations to prevent excessive memory use
            if (allocations.length > 50) {
              const cleaned = allocations.splice(0, 10);
              cleanupCount += cleaned.length;
              cleaned.forEach(buf => buf.fill(0)); // Clear buffer
            }
            
            memoryMonitor.sample();
            
          } catch (error) {
            // Handle out-of-memory gracefully
            console.warn('Memory allocation failed:', error.message);
            clearInterval(pressureInterval);
            resolve();
          }
        }, 100); // Every 100ms
        
        // Stop after duration
        setTimeout(() => {
          clearInterval(pressureInterval);
          resolve();
        }, pressureTestDuration);
      });
      
      await memoryPressureTest;
      
      // Clean up remaining allocations
      allocations.forEach(buf => buf.fill(0));
      allocations.length = 0;
      
      // Force garbage collection
      if (global.gc) {
        global.gc();
        global.gc(); // Call twice for thorough cleanup
      }
      
      const finalMemory = process.memoryUsage().heapUsed;
      const memoryDelta = finalMemory - initialMemoryUsage.heapUsed;
      
      // Memory pressure handling assertions
      expect(allocationCount).toBeGreaterThan(10); // Should have allocated some memory
      expect(cleanupCount).toBeGreaterThan(0); // Should have cleaned up
      expect(memoryDelta).toBeLessThan(100 * 1024 * 1024); // Less than 100MB residual
    });
  });

  describe('Resource Cleanup', () => {
    it('should properly clean up event listeners', async () => {
      const eventEmitters: EventEmitter[] = [];
      const totalEmitters = 100;
      const listenersPerEmitter = 5;
      
      // Create event emitters with multiple listeners
      for (let i = 0; i < totalEmitters; i++) {
        const emitter = new EventEmitter();
        
        // Add multiple listeners to each emitter
        for (let j = 0; j < listenersPerEmitter; j++) {
          const listenerName = `event-${j}`;
          const listener = (data: any) => {
            // Simulate event processing
            const processed = {
              timestamp: Date.now(),
              data,
              listenerId: `${i}-${j}`,
            };
            resourceTracking.eventListeners++;
          };
          
          emitter.on(listenerName, listener);
        }
        
        eventEmitters.push(emitter);
      }
      
      // Emit events to activate listeners
      const eventEmissionPromises = eventEmitters.map(async (emitter, index) => {
        for (let event = 0; event < listenersPerEmitter; event++) {
          emitter.emit(`event-${event}`, { 
            emitterIndex: index, 
            eventData: `test-data-${index}-${event}` 
          });
          
          // Small delay between emissions
          await new Promise(resolve => setTimeout(resolve, 1));
        }
      });
      
      await Promise.all(eventEmissionPromises);
      
      const beforeCleanupMemory = process.memoryUsage().heapUsed;
      
      // Clean up all event listeners
      eventEmitters.forEach(emitter => {
        emitter.removeAllListeners();
      });
      
      // Clear emitter references
      eventEmitters.length = 0;
      
      // Force garbage collection
      if (global.gc) {
        global.gc();
        await new Promise(resolve => setTimeout(resolve, 100));
        global.gc();
      }
      
      const afterCleanupMemory = process.memoryUsage().heapUsed;
      const memoryReclaimed = beforeCleanupMemory - afterCleanupMemory;
      
      // Event listener cleanup assertions
      expect(resourceTracking.eventListeners).toBe(totalEmitters * listenersPerEmitter);
      expect(memoryReclaimed).toBeGreaterThan(0); // Should reclaim some memory
    });

    it('should clean up timers and intervals properly', async () => {
      const timerIds: NodeJS.Timeout[] = [];
      const intervalIds: NodeJS.Timeout[] = [];
      const totalTimers = 50;
      const totalIntervals = 30;
      
      // Create multiple timers
      for (let i = 0; i < totalTimers; i++) {
        const timeout = setTimeout(() => {
          resourceTracking.activeTimers++;
        }, Math.random() * 1000);
        
        timerIds.push(timeout);
      }
      
      // Create multiple intervals
      for (let i = 0; i < totalIntervals; i++) {
        const interval = setInterval(() => {
          resourceTracking.activeTimers++;
        }, 100 + Math.random() * 500);
        
        intervalIds.push(interval);
      }
      
      // Let some timers/intervals execute
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const beforeCleanupMemory = process.memoryUsage().heapUsed;
      
      // Clean up all timers and intervals
      timerIds.forEach(timerId => clearTimeout(timerId));
      intervalIds.forEach(intervalId => clearInterval(intervalId));
      
      // Clear arrays
      timerIds.length = 0;
      intervalIds.length = 0;
      
      // Wait for cleanup
      await new Promise(resolve => setTimeout(resolve, 100));
      
      if (global.gc) {
        global.gc();
      }
      
      const afterCleanupMemory = process.memoryUsage().heapUsed;
      const memoryDelta = Math.abs(afterCleanupMemory - beforeCleanupMemory);
      
      // Timer cleanup assertions
      expect(resourceTracking.activeTimers).toBeGreaterThan(0); // Some should have executed
      expect(memoryDelta).toBeLessThan(5 * 1024 * 1024); // Memory delta should be small
    });

    it('should handle promise cleanup and prevent memory leaks', async () => {
      const promiseCount = 1000;
      const pendingPromises: Promise<any>[] = [];
      const resolvedPromises: any[] = [];
      const rejectedPromises: any[] = [];
      
      // Create a mix of resolving, rejecting, and pending promises
      for (let i = 0; i < promiseCount; i++) {
        let promise: Promise<any>;
        
        const promiseType = i % 3;
        switch (promiseType) {
          case 0: // Resolving promise
            promise = Promise.resolve(`resolved-${i}`);
            break;
          case 1: // Rejecting promise
            promise = Promise.reject(new Error(`rejected-${i}`));
            break;
          case 2: // Long-pending promise
            promise = new Promise((resolve) => {
              setTimeout(() => resolve(`delayed-${i}`), Math.random() * 2000);
            });
            break;
          default:
            promise = Promise.resolve(`default-${i}`);
        }
        
        pendingPromises.push(promise);
        resourceTracking.unclosedPromises++;
      }
      
      // Handle all promises
      const settlementResults = await Promise.allSettled(pendingPromises);
      
      settlementResults.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          resolvedPromises.push(result.value);
        } else {
          rejectedPromises.push(result.reason);
        }
        resourceTracking.unclosedPromises--;
      });
      
      const beforeCleanupMemory = process.memoryUsage().heapUsed;
      
      // Clean up promise arrays
      pendingPromises.length = 0;
      resolvedPromises.length = 0;
      rejectedPromises.length = 0;
      
      // Force garbage collection
      if (global.gc) {
        global.gc();
        await new Promise(resolve => setTimeout(resolve, 100));
        global.gc();
      }
      
      const afterCleanupMemory = process.memoryUsage().heapUsed;
      const memoryReclaimed = beforeCleanupMemory - afterCleanupMemory;
      
      // Promise cleanup assertions
      expect(resourceTracking.unclosedPromises).toBe(0); // All promises should be settled
      expect(settlementResults).toHaveLength(promiseCount);
      expect(memoryReclaimed).toBeGreaterThanOrEqual(0); // Should not grow significantly
    });
  });

  // Helper functions for memory stress tests
  function calculateHealthScore(metrics: any): number {
    if (!metrics) return 0;
    
    const cpuScore = Math.max(0, 100 - (metrics.cpu || 0));
    const memoryScore = Math.max(0, 100 - (metrics.memory?.percentage || 0));
    const errorScore = Math.max(0, 100 - (metrics.errorRate || 0) * 10);
    
    return (cpuScore + memoryScore + errorScore) / 3;
  }
  
  function detectAnomalies(metrics: any): string[] {
    const anomalies: string[] = [];
    
    if (metrics?.cpu > 90) anomalies.push('high-cpu');
    if (metrics?.memory?.percentage > 85) anomalies.push('high-memory');
    if (metrics?.errorRate > 5) anomalies.push('high-error-rate');
    if (metrics?.averageResponseTime > 1000) anomalies.push('slow-response');
    
    return anomalies;
  }
  
  function analyzeTrends(serviceId: string, metrics: any): any {
    // Simulate trend analysis
    return {
      serviceId,
      trend: Math.random() > 0.5 ? 'improving' : 'stable',
      confidence: Math.random(),
      dataPoints: Math.floor(Math.random() * 100) + 10,
    };
  }
});
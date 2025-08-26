/**
 * MongoDB Stress and Performance Tests
 * Tests database operations under load, concurrent access, and error scenarios
 */

import {
  MockMongooseConnection,
  mockMongoSuccess,
  mockMongoError,
  createLoadTestScenarios,
} from '../utils/mocks';
import {
  createMockServiceConfig,
  createMockHealthCheck,
  createMockHeartbeat,
  createMockIncident,
} from '../utils/mocks';
import {
  TEST_SERVICES,
  PERFORMANCE_SCENARIOS,
} from '../utils/fixtures';

// Mock mongoose for controlled testing
jest.mock('mongoose', () => ({
  connect: jest.fn(),
  connection: new MockMongooseConnection(),
  Schema: jest.fn().mockImplementation(() => ({})),
  model: jest.fn().mockImplementation((name) => {
    const createMockModel = (modelName: string) => {
      const mockModel = jest.fn().mockImplementation((data) => ({
        ...data,
        save: jest.fn().mockResolvedValue(data),
        _id: `mock_id_${Date.now()}`,
      }));
      
      // Static methods with timing simulation
      mockModel.create = jest.fn().mockImplementation(async (data) => {
        // Simulate database write time
        await new Promise(resolve => setTimeout(resolve, Math.random() * 10));
        return { ...data, _id: `${modelName}_${Date.now()}` };
      });
      
      mockModel.find = jest.fn().mockImplementation(() => ({
        sort: jest.fn().mockImplementation(async () => {
          // Simulate query time
          await new Promise(resolve => setTimeout(resolve, Math.random() * 20));
          return [];
        }),
        limit: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
      }));
      
      mockModel.findOne = jest.fn().mockImplementation(() => ({
        sort: jest.fn().mockImplementation(async () => {
          await new Promise(resolve => setTimeout(resolve, Math.random() * 15));
          return null;
        }),
      }));
      
      mockModel.deleteMany = jest.fn().mockImplementation(async (query) => {
        await new Promise(resolve => setTimeout(resolve, Math.random() * 25));
        return { deletedCount: Math.floor(Math.random() * 100) };
      });
      
      mockModel.updateOne = jest.fn().mockImplementation(async (filter, update) => {
        await new Promise(resolve => setTimeout(resolve, Math.random() * 15));
        return { matchedCount: 1, modifiedCount: 1 };
      });
      
      mockModel.updateMany = jest.fn().mockImplementation(async (filter, update) => {
        await new Promise(resolve => setTimeout(resolve, Math.random() * 30));
        return { matchedCount: 5, modifiedCount: 5 };
      });
      
      mockModel.aggregate = jest.fn().mockImplementation(async (pipeline) => {
        await new Promise(resolve => setTimeout(resolve, Math.random() * 50));
        return [];
      });
      
      return mockModel;
    };
    
    return createMockModel(name);
  }),
}));

describe('MongoDB Stress and Performance Tests', () => {
  let mongoose: any;
  let ServiceConfig: any;
  let HealthCheck: any;
  let Heartbeat: any;
  let Incident: any;

  beforeEach(() => {
    jest.clearAllMocks();
    mongoose = require('mongoose');
    
    // Create model instances
    ServiceConfig = mongoose.model('ServiceConfig');
    HealthCheck = mongoose.model('HealthCheck');
    Heartbeat = mongoose.model('Heartbeat');
    Incident = mongoose.model('Incident');
    
    // Set connection as connected
    mongoose.connection.setReadyState(1);
  });

  describe('High-Volume Data Operations', () => {
    it('should handle bulk health check insertions efficiently', async () => {
      const batchSize = 1000;
      const healthChecks = Array.from({ length: batchSize }, (_, i) => 
        createMockHealthCheck({
          serviceId: `service-${i % 10}`, // 10 different services
          timestamp: new Date(Date.now() - i * 1000), // Staggered timestamps
        })
      );

      const startTime = Date.now();
      
      // Simulate bulk insert
      const insertPromises = healthChecks.map(hc => HealthCheck.create(hc));
      const results = await Promise.all(insertPromises);
      
      const duration = Date.now() - startTime;
      const throughput = batchSize / (duration / 1000); // Records per second

      expect(results).toHaveLength(batchSize);
      expect(throughput).toBeGreaterThan(50); // At least 50 records per second
      expect(duration).toBeLessThan(20000); // Should complete within 20 seconds
    });

    it('should handle concurrent heartbeat processing', async () => {
      const concurrentBeats = 100;
      const services = TEST_SERVICES.slice(0, 5); // Use 5 services
      
      const heartbeatPromises = Array.from({ length: concurrentBeats }, (_, i) => {
        const service = services[i % services.length];
        return Heartbeat.create(createMockHeartbeat({
          serviceId: service.serviceId,
          receivedAt: new Date(Date.now() - i * 100), // 100ms intervals
        }));
      });

      const startTime = Date.now();
      const results = await Promise.all(heartbeatPromises);
      const processingTime = Date.now() - startTime;

      expect(results).toHaveLength(concurrentBeats);
      expect(processingTime).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxResponseTime);
    });

    it('should maintain performance during mixed read/write operations', async () => {
      const operationCount = 200;
      const operations = [];

      // Mix of different operations
      for (let i = 0; i < operationCount; i++) {
        const operationType = i % 4;
        
        switch (operationType) {
          case 0: // Create health check
            operations.push(HealthCheck.create(createMockHealthCheck()));
            break;
          case 1: // Read recent checks
            operations.push(HealthCheck.find().sort({ timestamp: -1 }).limit(10));
            break;
          case 2: // Create heartbeat
            operations.push(Heartbeat.create(createMockHeartbeat()));
            break;
          case 3: // Query service status
            operations.push(ServiceConfig.findOne({ serviceId: 'test-service' }));
            break;
        }
      }

      const startTime = Date.now();
      const results = await Promise.allSettled(operations);
      const totalTime = Date.now() - startTime;

      const successful = results.filter(r => r.status === 'fulfilled').length;
      const failed = results.filter(r => r.status === 'rejected').length;

      expect(successful).toBeGreaterThanOrEqual(operationCount * 0.95); // 95% success rate
      expect(failed).toBeLessThanOrEqual(operationCount * 0.05); // 5% failure tolerance
      expect(totalTime).toBeLessThan(30000); // Complete within 30 seconds
    });
  });

  describe('Database Connection Resilience', () => {
    it('should handle connection drops gracefully', async () => {
      let operationResults = [];
      
      // Start with connected state
      mongoose.connection.setReadyState(1);
      
      // Perform initial operations
      for (let i = 0; i < 10; i++) {
        try {
          const result = await HealthCheck.create(createMockHealthCheck());
          operationResults.push({ success: true, result });
        } catch (error) {
          operationResults.push({ success: false, error });
        }
        
        // Simulate connection drop after 5 operations
        if (i === 5) {
          mongoose.connection.setReadyState(0); // Disconnected
        }
      }

      const successfulOps = operationResults.filter(op => op.success).length;
      const failedOps = operationResults.filter(op => !op.success).length;

      expect(successfulOps).toBeGreaterThanOrEqual(5); // At least operations before disconnect
      expect(failedOps).toBeGreaterThan(0); // Some operations should fail after disconnect
    });

    it('should recover from connection restoration', async () => {
      // Start disconnected
      mongoose.connection.setReadyState(0);
      
      let reconnectionAttempts = 0;
      const maxAttempts = 5;
      
      const attemptOperation = async (): Promise<boolean> => {
        try {
          if (mongoose.connection.readyState !== 1) {
            reconnectionAttempts++;
            if (reconnectionAttempts >= 3) {
              // Simulate connection restoration
              mongoose.connection.setReadyState(1);
            }
            throw new Error('Database not connected');
          }
          
          await HealthCheck.create(createMockHealthCheck());
          return true;
        } catch (error) {
          if (reconnectionAttempts < maxAttempts) {
            // Retry after delay
            await new Promise(resolve => setTimeout(resolve, 100));
            return attemptOperation();
          }
          throw error;
        }
      };

      const result = await attemptOperation();
      
      expect(result).toBe(true);
      expect(reconnectionAttempts).toBeGreaterThanOrEqual(3);
      expect(mongoose.connection.readyState).toBe(1);
    });

    it('should handle slow query scenarios', async () => {
      // Override model methods to simulate slow queries
      const slowQueryDelay = 2000; // 2 seconds
      
      HealthCheck.find = jest.fn().mockImplementation(async () => {
        await new Promise(resolve => setTimeout(resolve, slowQueryDelay));
        return [];
      });

      const queries = [];
      const startTime = Date.now();
      
      // Start multiple slow queries
      for (let i = 0; i < 5; i++) {
        queries.push(HealthCheck.find({ serviceId: `service-${i}` }));
      }

      const results = await Promise.allSettled(queries);
      const totalTime = Date.now() - startTime;

      // All queries should complete, but some might timeout in real scenarios
      expect(results.filter(r => r.status === 'fulfilled').length).toBeGreaterThanOrEqual(3);
      expect(totalTime).toBeGreaterThanOrEqual(slowQueryDelay); // At least as long as one slow query
    });
  });

  describe('Data Consistency and Integrity', () => {
    it('should maintain data consistency during concurrent writes', async () => {
      const serviceId = 'concurrent-test-service';
      const concurrentUpdates = 50;
      
      // Simulate concurrent incident updates
      const updatePromises = Array.from({ length: concurrentUpdates }, async (_, i) => {
        const incident = createMockIncident({ serviceId, errorDetails: { attempt: i } });
        return Incident.create(incident);
      });

      const results = await Promise.allSettled(updatePromises);
      const successful = results.filter(r => r.status === 'fulfilled').length;

      // Should handle most concurrent writes successfully
      expect(successful).toBeGreaterThanOrEqual(concurrentUpdates * 0.9);
    });

    it('should prevent data corruption during rapid updates', async () => {
      const serviceId = 'rapid-update-service';
      let updateCounter = 0;
      
      const rapidUpdates = Array.from({ length: 20 }, async () => {
        const currentCount = ++updateCounter;
        
        // Simulate rapid status updates
        return ServiceConfig.updateOne(
          { serviceId },
          { 
            lastUpdate: new Date(), 
            updateCount: currentCount 
          },
          { upsert: true }
        );
      });

      const results = await Promise.allSettled(rapidUpdates);
      const successful = results.filter(r => r.status === 'fulfilled');

      expect(successful.length).toBeGreaterThanOrEqual(15); // Most updates should succeed
      expect(updateCounter).toBe(20); // All updates attempted
    });

    it('should handle transaction-like operations correctly', async () => {
      const serviceId = 'transaction-test-service';
      
      // Simulate a complex monitoring cycle that involves multiple operations
      const monitoringCycle = async () => {
        try {
          // 1. Create health check
          const healthCheck = await HealthCheck.create(createMockHealthCheck({ serviceId }));
          
          // 2. Update service configuration
          await ServiceConfig.updateOne(
            { serviceId },
            { lastHealthCheck: healthCheck._id },
            { upsert: true }
          );
          
          // 3. Check for incidents
          const openIncident = await Incident.findOne({ 
            serviceId, 
            status: 'open' 
          });
          
          if (!openIncident && healthCheck.status === 'unhealthy') {
            // 4. Create incident if needed
            await Incident.create(createMockIncident({ serviceId }));
          }
          
          return { success: true };
        } catch (error) {
          return { success: false, error };
        }
      };

      // Run multiple monitoring cycles concurrently
      const cycles = await Promise.all(
        Array.from({ length: 10 }, () => monitoringCycle())
      );

      const successful = cycles.filter(c => c.success).length;
      expect(successful).toBeGreaterThanOrEqual(8); // Most cycles should complete successfully
    });
  });

  describe('Memory and Resource Management', () => {
    it('should handle large result sets without memory leaks', async () => {
      const largeResultSize = 1000;
      
      // Mock a large query result
      HealthCheck.find = jest.fn().mockImplementation(() => ({
        sort: jest.fn().mockImplementation(() => ({
          limit: jest.fn().mockResolvedValue(
            Array.from({ length: largeResultSize }, (_, i) => 
              createMockHealthCheck({ serviceId: `service-${i}` })
            )
          ),
        })),
      }));

      const initialMemory = process.memoryUsage().heapUsed;
      
      // Process large result sets multiple times
      for (let batch = 0; batch < 5; batch++) {
        const results = await HealthCheck.find().sort({ timestamp: -1 }).limit(largeResultSize);
        expect(results).toHaveLength(largeResultSize);
        
        // Simulate processing the results
        results.forEach(record => {
          expect(record.serviceId).toBeDefined();
        });
        
        // Force garbage collection if available
        if (global.gc) {
          global.gc();
        }
      }

      const finalMemory = process.memoryUsage().heapUsed;
      const memoryGrowth = finalMemory - initialMemory;
      
      // Memory growth should be reasonable (less than 50MB)
      expect(memoryGrowth).toBeLessThan(50 * 1024 * 1024);
    });

    it('should clean up resources efficiently during bulk operations', async () => {
      const bulkOperations = [];
      
      // Create many operations that would allocate resources
      for (let i = 0; i < 100; i++) {
        bulkOperations.push(
          HealthCheck.create(createMockHealthCheck({ serviceId: `bulk-${i}` }))
        );
        bulkOperations.push(
          Heartbeat.create(createMockHeartbeat({ serviceId: `bulk-${i}` }))
        );
      }

      const memoryBefore = process.memoryUsage();
      
      await Promise.all(bulkOperations);
      
      // Allow some time for cleanup
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const memoryAfter = process.memoryUsage();
      const memoryDelta = memoryAfter.heapUsed - memoryBefore.heapUsed;
      
      // Memory delta should be reasonable for the operations performed
      expect(memoryDelta).toBeLessThan(20 * 1024 * 1024); // Less than 20MB growth
    });
  });

  describe('Database Performance Metrics', () => {
    it('should meet performance benchmarks for common operations', async () => {
      const benchmarks = {
        singleInsert: 100,    // ms
        bulkInsert: 10,       // records per ms
        singleQuery: 50,      // ms
        complexQuery: 200,    // ms
        update: 75,           // ms
        delete: 100,          // ms
      };

      // Test single insert
      let startTime = Date.now();
      await HealthCheck.create(createMockHealthCheck());
      let duration = Date.now() - startTime;
      expect(duration).toBeLessThan(benchmarks.singleInsert);

      // Test single query
      startTime = Date.now();
      await HealthCheck.findOne({ serviceId: 'test' });
      duration = Date.now() - startTime;
      expect(duration).toBeLessThan(benchmarks.singleQuery);

      // Test update
      startTime = Date.now();
      await ServiceConfig.updateOne({ serviceId: 'test' }, { lastUpdate: new Date() });
      duration = Date.now() - startTime;
      expect(duration).toBeLessThan(benchmarks.update);
    });

    it('should scale performance with increased load', async () => {
      const loadLevels = [10, 50, 100, 200];
      const performanceResults = [];

      for (const load of loadLevels) {
        const operations = Array.from({ length: load }, () => 
          HealthCheck.create(createMockHealthCheck())
        );

        const startTime = Date.now();
        await Promise.all(operations);
        const duration = Date.now() - startTime;
        
        const throughput = load / (duration / 1000);
        performanceResults.push({ load, duration, throughput });
      }

      // Verify that throughput doesn't degrade significantly with increased load
      const initialThroughput = performanceResults[0].throughput;
      const finalThroughput = performanceResults[performanceResults.length - 1].throughput;
      
      // Final throughput should be at least 50% of initial throughput
      expect(finalThroughput).toBeGreaterThanOrEqual(initialThroughput * 0.5);
    });
  });
});
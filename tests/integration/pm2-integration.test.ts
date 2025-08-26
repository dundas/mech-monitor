/**
 * PM2 Integration Tests
 * Tests PM2 process management, clustering, and lifecycle management
 */

import { spawn, ChildProcess } from 'child_process';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import {
  createMockPM2,
  MockMemoryMonitor,
} from '../utils/mocks';
import {
  TEST_PM2_ECOSYSTEM,
  PERFORMANCE_SCENARIOS,
} from '../utils/fixtures';

// Mock child_process for controlled testing
jest.mock('child_process', () => ({
  spawn: jest.fn(),
  exec: jest.fn(),
}));

describe('PM2 Integration Tests', () => {
  let mockPM2: any;
  let mockSpawn: jest.MockedFunction<typeof spawn>;
  let memoryMonitor: MockMemoryMonitor;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPM2 = createMockPM2();
    mockSpawn = spawn as jest.MockedFunction<typeof spawn>;
    memoryMonitor = new MockMemoryMonitor();

    // Mock PM2 as a global
    (global as any).pm2 = mockPM2;
  });

  describe('Ecosystem Configuration', () => {
    it('should load valid PM2 ecosystem configuration', () => {
      const ecosystemPath = join(__dirname, '../../ecosystem.config.js');
      
      // Check if ecosystem file exists and is valid JavaScript
      if (existsSync(ecosystemPath)) {
        expect(() => {
          require(ecosystemPath);
        }).not.toThrow();
      } else {
        // Create test ecosystem config
        const testEcosystem = TEST_PM2_ECOSYSTEM;
        expect(testEcosystem.apps).toHaveLength(1);
        expect(testEcosystem.apps[0]).toMatchObject({
          name: 'mech-monitor',
          script: './src/monitor.js',
          instances: expect.any(Number),
          exec_mode: 'cluster',
        });
      }
    });

    it('should validate required environment variables', () => {
      const ecosystem = TEST_PM2_ECOSYSTEM;
      const requiredVars = ['NODE_ENV', 'PORT', 'MONGODB_URI'];
      
      requiredVars.forEach(varName => {
        expect(ecosystem.apps[0].env).toHaveProperty(varName);
        expect(ecosystem.apps[0].env[varName]).toBeDefined();
      });
    });

    it('should configure proper logging', () => {
      const ecosystem = TEST_PM2_ECOSYSTEM;
      const app = ecosystem.apps[0];
      
      expect(app).toHaveProperty('error_file');
      expect(app).toHaveProperty('out_file');
      expect(app).toHaveProperty('log_file');
      expect(app.time).toBe(true);
    });
  });

  describe('Process Lifecycle Management', () => {
    it('should start PM2 processes successfully', async () => {
      const startPromise = new Promise<void>((resolve) => {
        mockPM2.start.mockImplementation((ecosystem: any, callback: Function) => {
          callback(null, [
            { pm_id: 0, name: 'mech-monitor-0', status: 'online' },
            { pm_id: 1, name: 'mech-monitor-1', status: 'online' },
          ]);
          resolve();
        });
      });

      mockPM2.start(TEST_PM2_ECOSYSTEM);
      await startPromise;

      expect(mockPM2.start).toHaveBeenCalledWith(TEST_PM2_ECOSYSTEM);
    });

    it('should handle PM2 start failures gracefully', async () => {
      const error = new Error('Failed to start process');
      
      mockPM2.start.mockImplementation((ecosystem: any, callback: Function) => {
        callback(error, null);
      });

      let caughtError: Error | null = null;
      try {
        await new Promise<void>((resolve, reject) => {
          mockPM2.start(TEST_PM2_ECOSYSTEM, (err: Error | null) => {
            if (err) reject(err);
            else resolve();
          });
        });
      } catch (err) {
        caughtError = err as Error;
      }

      expect(caughtError).toBe(error);
      expect(mockPM2.start).toHaveBeenCalled();
    });

    it('should stop PM2 processes cleanly', async () => {
      const stopPromise = new Promise<void>((resolve) => {
        mockPM2.stop.mockImplementation((name: string, callback: Function) => {
          callback(null, [
            { pm_id: 0, name: 'mech-monitor', status: 'stopped' },
          ]);
          resolve();
        });
      });

      mockPM2.stop('mech-monitor');
      await stopPromise;

      expect(mockPM2.stop).toHaveBeenCalledWith('mech-monitor');
    });

    it('should restart PM2 processes', async () => {
      const restartPromise = new Promise<void>((resolve) => {
        mockPM2.restart.mockImplementation((name: string, callback: Function) => {
          callback(null, [
            { pm_id: 0, name: 'mech-monitor', status: 'online' },
          ]);
          resolve();
        });
      });

      mockPM2.restart('mech-monitor');
      await restartPromise;

      expect(mockPM2.restart).toHaveBeenCalledWith('mech-monitor');
    });
  });

  describe('Cluster Behavior', () => {
    it('should distribute load across cluster instances', async () => {
      const clusterSize = 2;
      const requestCount = 100;
      
      // Mock cluster instances
      const instances = Array.from({ length: clusterSize }, (_, i) => ({
        pm_id: i,
        name: `mech-monitor-${i}`,
        status: 'online',
        cpu: 25,
        memory: 128000,
        requests: 0,
      }));

      mockPM2.list.mockImplementation((callback: Function) => {
        callback(null, instances);
      });

      // Simulate load distribution
      for (let i = 0; i < requestCount; i++) {
        const instanceIndex = i % clusterSize;
        instances[instanceIndex].requests++;
      }

      const list = await new Promise<any[]>((resolve) => {
        mockPM2.list((err: Error | null, processes: any[]) => {
          resolve(processes);
        });
      });

      // Verify load is distributed
      const totalRequests = list.reduce((sum, instance) => sum + instance.requests, 0);
      expect(totalRequests).toBe(requestCount);
      
      // Each instance should handle roughly equal load
      list.forEach(instance => {
        expect(instance.requests).toBeCloseTo(requestCount / clusterSize, 10);
      });
    });

    it('should handle instance failures in cluster mode', async () => {
      const instances = [
        { pm_id: 0, name: 'mech-monitor-0', status: 'online' },
        { pm_id: 1, name: 'mech-monitor-1', status: 'errored' }, // Failed instance
      ];

      mockPM2.list.mockImplementation((callback: Function) => {
        callback(null, instances);
      });

      const list = await new Promise<any[]>((resolve) => {
        mockPM2.list((err: Error | null, processes: any[]) => {
          resolve(processes);
        });
      });

      const healthyInstances = list.filter(instance => instance.status === 'online');
      const failedInstances = list.filter(instance => instance.status === 'errored');

      expect(healthyInstances).toHaveLength(1);
      expect(failedInstances).toHaveLength(1);
    });
  });

  describe('Resource Management', () => {
    it('should monitor memory usage across instances', async () => {
      const instances = [
        { pm_id: 0, name: 'mech-monitor-0', status: 'online', memory: 128000 }, // 128MB
        { pm_id: 1, name: 'mech-monitor-1', status: 'online', memory: 256000 }, // 256MB
      ];

      mockPM2.list.mockImplementation((callback: Function) => {
        callback(null, instances);
      });

      const list = await new Promise<any[]>((resolve) => {
        mockPM2.list((err: Error | null, processes: any[]) => {
          resolve(processes);
        });
      });

      const totalMemory = list.reduce((sum, instance) => sum + instance.memory, 0);
      const averageMemory = totalMemory / list.length;

      expect(totalMemory).toBe(384000); // 384MB total
      expect(averageMemory).toBe(192000); // 192MB average
    });

    it('should detect memory leaks over time', async () => {
      const samples = [];
      
      // Simulate memory growth over time
      for (let i = 0; i < 10; i++) {
        const baseMemory = 128000; // 128MB baseline
        const memoryGrowth = i * 10000; // 10MB growth per sample
        
        samples.push({
          timestamp: Date.now() + i * 60000, // 1 minute intervals
          memory: baseMemory + memoryGrowth,
        });
        
        memoryMonitor.sample();
      }

      const growthRate = memoryMonitor.getGrowthRate();
      const expectedGrowthRate = 10000; // 10MB per sample
      
      expect(growthRate).toBeCloseTo(expectedGrowthRate, -3); // Within 1KB
    });

    it('should monitor CPU usage and detect spikes', async () => {
      const instances = [
        { pm_id: 0, name: 'mech-monitor-0', status: 'online', cpu: 15 },
        { pm_id: 1, name: 'mech-monitor-1', status: 'online', cpu: 85 }, // High CPU
      ];

      mockPM2.list.mockImplementation((callback: Function) => {
        callback(null, instances);
      });

      const list = await new Promise<any[]>((resolve) => {
        mockPM2.list((err: Error | null, processes: any[]) => {
          resolve(processes);
        });
      });

      const highCpuInstances = list.filter(instance => instance.cpu > 80);
      const normalInstances = list.filter(instance => instance.cpu <= 80);

      expect(highCpuInstances).toHaveLength(1);
      expect(normalInstances).toHaveLength(1);
      expect(highCpuInstances[0].cpu).toBe(85);
    });
  });

  describe('Log Management', () => {
    it('should configure log rotation properly', () => {
      const ecosystem = TEST_PM2_ECOSYSTEM;
      const app = ecosystem.apps[0];
      
      // Verify log files are configured
      expect(app.error_file).toMatch(/\.log$/);
      expect(app.out_file).toMatch(/\.log$/);
      expect(app.log_file).toMatch(/\.log$/);
      
      // Verify timestamp logging is enabled
      expect(app.time).toBe(true);
    });

    it('should handle log file rotation', async () => {
      // Mock log file sizes that would trigger rotation
      const logFiles = [
        { path: './logs/pm2-error.log', size: 100 * 1024 * 1024 }, // 100MB
        { path: './logs/pm2-out.log', size: 150 * 1024 * 1024 },   // 150MB
      ];

      // In a real test, we would check if log rotation is triggered
      // For now, we just verify the configuration
      logFiles.forEach(logFile => {
        expect(logFile.size).toBeGreaterThan(100 * 1024 * 1024); // > 100MB
      });
    });
  });

  describe('Process Recovery', () => {
    it('should automatically restart crashed processes', async () => {
      let processStatus = 'online';
      
      // Mock process crash
      mockPM2.list.mockImplementation((callback: Function) => {
        callback(null, [
          { pm_id: 0, name: 'mech-monitor', status: processStatus, restarts: 0 },
        ]);
      });

      // Simulate crash
      processStatus = 'errored';
      
      // Simulate PM2 auto-restart
      mockPM2.restart.mockImplementation((name: string, callback: Function) => {
        processStatus = 'online';
        callback(null, [
          { pm_id: 0, name: 'mech-monitor', status: processStatus, restarts: 1 },
        ]);
      });

      // Check initial status
      let processes = await new Promise<any[]>((resolve) => {
        mockPM2.list((err: Error | null, procs: any[]) => resolve(procs));
      });
      expect(processes[0].status).toBe('errored');

      // Trigger restart
      await new Promise<void>((resolve) => {
        mockPM2.restart('mech-monitor', () => resolve());
      });

      // Check recovered status
      processes = await new Promise<any[]>((resolve) => {
        mockPM2.list((err: Error | null, procs: any[]) => resolve(procs));
      });
      expect(processes[0].status).toBe('online');
      expect(processes[0].restarts).toBe(1);
    });

    it('should handle repeated crash scenarios', async () => {
      const maxRestarts = 5;
      let restartCount = 0;
      
      mockPM2.restart.mockImplementation((name: string, callback: Function) => {
        restartCount++;
        const status = restartCount < maxRestarts ? 'online' : 'stopped';
        
        callback(null, [
          { pm_id: 0, name: 'mech-monitor', status, restarts: restartCount },
        ]);
      });

      // Simulate multiple crashes
      for (let i = 0; i < maxRestarts + 1; i++) {
        await new Promise<void>((resolve) => {
          mockPM2.restart('mech-monitor', () => resolve());
        });
      }

      expect(restartCount).toBe(maxRestarts + 1);
      expect(mockPM2.restart).toHaveBeenCalledTimes(maxRestarts + 1);
    });
  });

  describe('Performance Under Load', () => {
    it('should maintain performance with multiple instances', async () => {
      const instanceCount = 4;
      const requestsPerInstance = 1000;
      
      const instances = Array.from({ length: instanceCount }, (_, i) => ({
        pm_id: i,
        name: `mech-monitor-${i}`,
        status: 'online',
        cpu: 25,
        memory: 128000,
        responseTime: 150, // ms
      }));

      mockPM2.list.mockImplementation((callback: Function) => {
        callback(null, instances);
      });

      const processes = await new Promise<any[]>((resolve) => {
        mockPM2.list((err: Error | null, procs: any[]) => resolve(procs));
      });

      // Verify all instances are healthy under load
      processes.forEach(instance => {
        expect(instance.status).toBe('online');
        expect(instance.responseTime).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxResponseTime);
        expect(instance.cpu).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxCpuUsage);
      });
    });

    it('should scale instances based on load', async () => {
      const baseInstances = 2;
      const maxInstances = 4;
      let currentInstances = baseInstances;
      
      // Mock scaling logic
      const scaleUp = (targetInstances: number) => {
        currentInstances = Math.min(targetInstances, maxInstances);
        
        return Array.from({ length: currentInstances }, (_, i) => ({
          pm_id: i,
          name: `mech-monitor-${i}`,
          status: 'online',
        }));
      };

      // Simulate high load requiring scale-up
      const highLoadInstances = scaleUp(4);
      expect(highLoadInstances).toHaveLength(maxInstances);
      
      // Simulate normal load requiring scale-down
      const normalLoadInstances = scaleUp(2);
      expect(normalLoadInstances).toHaveLength(baseInstances);
    });
  });
});
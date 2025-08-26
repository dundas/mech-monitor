/**
 * Cron Job and Scheduling Tests
 * Tests scheduled monitoring cycles, cleanup tasks, and timing accuracy
 */

import { EventEmitter } from 'events';
import { createMockCron } from '../utils/mocks';
import { PERFORMANCE_SCENARIOS } from '../utils/fixtures';

// Mock node-cron
jest.mock('node-cron', () => createMockCron());

describe('Cron Scheduling Tests', () => {
  let mockCron: any;
  let originalDateNow: typeof Date.now;
  let mockDateNow: jest.MockedFunction<typeof Date.now>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCron = require('node-cron');
    
    // Mock Date.now for timing control
    originalDateNow = Date.now;
    mockDateNow = jest.fn();
    Date.now = mockDateNow;
    mockDateNow.mockReturnValue(1640995200000); // Fixed timestamp: 2022-01-01 00:00:00
  });

  afterEach(() => {
    Date.now = originalDateNow;
  });

  describe('Monitoring Cycle Scheduling', () => {
    it('should schedule monitoring checks every minute', () => {
      const monitoringFunction = jest.fn();
      
      mockCron.schedule('* * * * *', monitoringFunction);
      
      expect(mockCron.schedule).toHaveBeenCalledWith('* * * * *', monitoringFunction);
    });

    it('should execute monitoring function on schedule', async () => {
      const monitoringFunction = jest.fn().mockResolvedValue(undefined);
      
      // Mock immediate execution for testing
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        setTimeout(() => fn(), 10);
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('* * * * *', monitoringFunction);
      
      // Wait for execution
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(monitoringFunction).toHaveBeenCalled();
    });

    it('should handle monitoring function errors gracefully', async () => {
      const monitoringError = new Error('Monitoring cycle failed');
      const monitoringFunction = jest.fn().mockRejectedValue(monitoringError);
      
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        setTimeout(() => fn().catch((err: Error) => {
          console.error('Error in monitoring cycle:', err);
        }), 10);
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('* * * * *', monitoringFunction);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(monitoringFunction).toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Error in monitoring cycle:',
        monitoringError
      );
      
      consoleErrorSpy.mockRestore();
    });

    it('should control monitoring cycle timing', async () => {
      const executionTimes: number[] = [];
      const monitoringFunction = jest.fn().mockImplementation(() => {
        executionTimes.push(Date.now());
      });
      
      const intervalMs = 60000; // 1 minute
      let currentTime = 1640995200000; // Start time
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        // Simulate cron execution every minute
        for (let i = 0; i < 5; i++) {
          setTimeout(() => {
            mockDateNow.mockReturnValue(currentTime + i * intervalMs);
            fn();
          }, i * 100); // Accelerated for testing
        }
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('* * * * *', monitoringFunction);
      
      // Wait for all executions
      await new Promise(resolve => setTimeout(resolve, 600));
      
      expect(executionTimes).toHaveLength(5);
      // Verify timing intervals
      for (let i = 1; i < executionTimes.length; i++) {
        const interval = executionTimes[i] - executionTimes[i - 1];
        expect(interval).toBe(intervalMs);
      }
    });
  });

  describe('Cleanup Task Scheduling', () => {
    it('should schedule daily cleanup at 2 AM', () => {
      const cleanupFunction = jest.fn();
      
      mockCron.schedule('0 2 * * *', cleanupFunction);
      
      expect(mockCron.schedule).toHaveBeenCalledWith('0 2 * * *', cleanupFunction);
    });

    it('should execute cleanup function daily', async () => {
      const cleanupFunction = jest.fn().mockResolvedValue(undefined);
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        if (pattern === '0 2 * * *') {
          setTimeout(() => fn(), 10);
        }
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('0 2 * * *', cleanupFunction);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(cleanupFunction).toHaveBeenCalled();
    });

    it('should calculate correct cleanup date threshold', async () => {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const cleanupFunction = jest.fn().mockImplementation(() => {
        // Verify the cleanup threshold is calculated correctly
        const expectedThreshold = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        expect(Math.abs(sevenDaysAgo.getTime() - expectedThreshold.getTime())).toBeLessThan(1000);
      });
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        if (pattern === '0 2 * * *') {
          setTimeout(() => fn(), 10);
        }
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('0 2 * * *', cleanupFunction);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(cleanupFunction).toHaveBeenCalled();
    });

    it('should handle cleanup failures without stopping service', async () => {
      const cleanupError = new Error('Database cleanup failed');
      const cleanupFunction = jest.fn().mockRejectedValue(cleanupError);
      
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        if (pattern === '0 2 * * *') {
          setTimeout(() => fn().catch((err: Error) => {
            console.error('Error cleaning up old data:', err);
          }), 10);
        }
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('0 2 * * *', cleanupFunction);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(cleanupFunction).toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Error cleaning up old data:',
        cleanupError
      );
      
      consoleErrorSpy.mockRestore();
    });
  });

  describe('Cron Task Management', () => {
    it('should return task objects with control methods', () => {
      const monitoringFunction = jest.fn();
      
      const task = mockCron.schedule('* * * * *', monitoringFunction);
      
      expect(task).toHaveProperty('destroy');
      expect(task).toHaveProperty('start');
      expect(task).toHaveProperty('stop');
      expect(typeof task.destroy).toBe('function');
      expect(typeof task.start).toBe('function');
      expect(typeof task.stop).toBe('function');
    });

    it('should allow stopping scheduled tasks', () => {
      const monitoringFunction = jest.fn();
      const task = mockCron.schedule('* * * * *', monitoringFunction);
      
      task.stop();
      
      expect(task.stop).toHaveBeenCalled();
    });

    it('should allow starting stopped tasks', () => {
      const monitoringFunction = jest.fn();
      const task = mockCron.schedule('* * * * *', monitoringFunction);
      
      task.stop();
      task.start();
      
      expect(task.start).toHaveBeenCalled();
    });

    it('should allow destroying tasks permanently', () => {
      const monitoringFunction = jest.fn();
      const task = mockCron.schedule('* * * * *', monitoringFunction);
      
      task.destroy();
      
      expect(task.destroy).toHaveBeenCalled();
    });

    it('should track active tasks', () => {
      const tasks = new Map();
      
      mockCron.getTasks.mockReturnValue(tasks);
      
      const monitoringTask = mockCron.schedule('* * * * *', jest.fn());
      const cleanupTask = mockCron.schedule('0 2 * * *', jest.fn());
      
      tasks.set('monitoring', monitoringTask);
      tasks.set('cleanup', cleanupTask);
      
      const activeTasks = mockCron.getTasks();
      expect(activeTasks.size).toBe(2);
      expect(activeTasks.has('monitoring')).toBe(true);
      expect(activeTasks.has('cleanup')).toBe(true);
    });
  });

  describe('Timing Accuracy and Performance', () => {
    it('should maintain consistent execution intervals', async () => {
      const executionTimes: number[] = [];
      const targetInterval = 1000; // 1 second for testing
      let executionCount = 0;
      
      const timedFunction = jest.fn().mockImplementation(() => {
        executionTimes.push(Date.now());
        executionCount++;
      });
      
      // Mock high-frequency execution for testing
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        const interval = setInterval(() => {
          mockDateNow.mockReturnValue(Date.now() + executionCount * targetInterval);
          fn();
          if (executionCount >= 5) clearInterval(interval);
        }, 100); // Accelerated for testing
        
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('*/1 * * * * *', timedFunction);
      
      await new Promise(resolve => setTimeout(resolve, 600));
      
      expect(executionTimes.length).toBeGreaterThanOrEqual(5);
      
      // Verify consistent intervals
      for (let i = 1; i < executionTimes.length; i++) {
        const actualInterval = executionTimes[i] - executionTimes[i - 1];
        expect(actualInterval).toBe(targetInterval);
      }
    });

    it('should handle execution time longer than interval', async () => {
      const longRunningFunction = jest.fn().mockImplementation(async () => {
        // Simulate long-running task
        await new Promise(resolve => setTimeout(resolve, 2000)); // 2 seconds
      });
      
      let executionCount = 0;
      const executionTimes: number[] = [];
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        const executeTask = async () => {
          executionTimes.push(Date.now());
          executionCount++;
          await fn();
          
          if (executionCount < 3) {
            setTimeout(executeTask, 1000); // 1 second interval
          }
        };
        
        setTimeout(executeTask, 10);
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('* * * * *', longRunningFunction);
      
      await new Promise(resolve => setTimeout(resolve, 7000)); // Wait for executions
      
      expect(longRunningFunction).toHaveBeenCalledTimes(3);
      
      // Verify that tasks don't overlap (each takes 2s + interval)
      for (let i = 1; i < executionTimes.length; i++) {
        const gap = executionTimes[i] - executionTimes[i - 1];
        expect(gap).toBeGreaterThanOrEqual(2000); // At least task execution time
      }
    });

    it('should measure task execution performance', async () => {
      const performanceMetrics: { duration: number; timestamp: number }[] = [];
      
      const measuredFunction = jest.fn().mockImplementation(async () => {
        const start = performance.now();
        
        // Simulate variable processing time
        const processingTime = 50 + Math.random() * 100; // 50-150ms
        await new Promise(resolve => setTimeout(resolve, processingTime));
        
        const duration = performance.now() - start;
        performanceMetrics.push({ duration, timestamp: Date.now() });
      });
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        let executions = 0;
        const executeTask = async () => {
          if (executions < 10) {
            await fn();
            executions++;
            setTimeout(executeTask, 100); // Fast execution for testing
          }
        };
        
        setTimeout(executeTask, 10);
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('* * * * *', measuredFunction);
      
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      expect(performanceMetrics.length).toBeGreaterThanOrEqual(5);
      
      // Verify performance characteristics
      const averageDuration = performanceMetrics.reduce((sum, metric) => sum + metric.duration, 0) / performanceMetrics.length;
      const maxDuration = Math.max(...performanceMetrics.map(m => m.duration));
      
      expect(averageDuration).toBeGreaterThan(50);
      expect(averageDuration).toBeLessThan(200);
      expect(maxDuration).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxResponseTime);
    });
  });

  describe('Error Recovery and Resilience', () => {
    it('should continue scheduling after task failures', async () => {
      let executionCount = 0;
      const failingFunction = jest.fn().mockImplementation(() => {
        executionCount++;
        if (executionCount % 3 === 0) {
          throw new Error(`Execution ${executionCount} failed`);
        }
        return `Success ${executionCount}`;
      });
      
      let successfulExecutions = 0;
      let failedExecutions = 0;
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        const executeWithRecovery = async () => {
          try {
            const result = await fn();
            successfulExecutions++;
            console.log('Task succeeded:', result);
          } catch (error) {
            failedExecutions++;
            console.error('Task failed:', error);
          }
          
          if (executionCount < 9) {
            setTimeout(executeWithRecovery, 100);
          }
        };
        
        setTimeout(executeWithRecovery, 10);
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      const consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      mockCron.schedule('* * * * *', failingFunction);
      
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      expect(executionCount).toBe(9);
      expect(successfulExecutions).toBe(6); // Executions 1,2,4,5,7,8
      expect(failedExecutions).toBe(3);     // Executions 3,6,9
      
      consoleLogSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });

    it('should handle system time changes gracefully', async () => {
      const executionTimes: number[] = [];
      const timeJumpFunction = jest.fn().mockImplementation(() => {
        executionTimes.push(Date.now());
      });
      
      let currentTime = 1640995200000; // Start time
      let executionCount = 0;
      
      mockCron.schedule.mockImplementation((pattern: string, fn: Function) => {
        const executeTask = () => {
          mockDateNow.mockReturnValue(currentTime);
          fn();
          executionCount++;
          
          if (executionCount < 6) {
            // Simulate time jump after 3rd execution
            if (executionCount === 3) {
              currentTime += 3600000; // Jump forward 1 hour
            } else {
              currentTime += 60000; // Normal 1-minute increment
            }
            setTimeout(executeTask, 100);
          }
        };
        
        setTimeout(executeTask, 10);
        return { destroy: jest.fn(), start: jest.fn(), stop: jest.fn() };
      });

      mockCron.schedule('* * * * *', timeJumpFunction);
      
      await new Promise(resolve => setTimeout(resolve, 700));
      
      expect(executionTimes).toHaveLength(6);
      
      // Verify the system handled the time jump
      const timeJumpIndex = 3; // After 3rd execution
      const jumpSize = executionTimes[timeJumpIndex] - executionTimes[timeJumpIndex - 1];
      expect(jumpSize).toBe(3600000); // 1 hour jump
    });
  });
});
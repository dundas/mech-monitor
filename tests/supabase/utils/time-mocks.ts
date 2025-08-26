/**
 * AGENT 5: Mock Infrastructure Builder
 * Time manipulation utilities for cron, intervals, and timeout testing
 */

// Time control utilities for testing
export class TimeMockManager {
  private originalSetTimeout: typeof setTimeout;
  private originalSetInterval: typeof setInterval;
  private originalClearTimeout: typeof clearTimeout;
  private originalClearInterval: typeof clearInterval;
  private originalDateNow: typeof Date.now;
  
  private mockTime: number;
  private timeouts: Map<number, { callback: Function; time: number; id: number }> = new Map();
  private intervals: Map<number, { callback: Function; interval: number; id: number; lastRun: number }> = new Map();
  private nextId: number = 1;
  private isInstalled: boolean = false;

  constructor() {
    this.originalSetTimeout = global.setTimeout;
    this.originalSetInterval = global.setInterval;
    this.originalClearTimeout = global.clearTimeout;
    this.originalClearInterval = global.clearInterval;
    this.originalDateNow = Date.now;
    this.mockTime = Date.now();
  }

  // Install time mocks
  install() {
    if (this.isInstalled) return;
    
    this.isInstalled = true;
    this.mockTime = Date.now();

    // Mock setTimeout
    global.setTimeout = ((callback: Function, delay: number) => {
      const id = this.nextId++;
      this.timeouts.set(id, {
        callback,
        time: this.mockTime + delay,
        id
      });
      return id as any;
    }) as any;

    // Mock setInterval
    global.setInterval = ((callback: Function, interval: number) => {
      const id = this.nextId++;
      this.intervals.set(id, {
        callback,
        interval,
        id,
        lastRun: this.mockTime
      });
      return id as any;
    }) as any;

    // Mock clearTimeout
    global.clearTimeout = (id: any) => {
      this.timeouts.delete(id);
    };

    // Mock clearInterval
    global.clearInterval = (id: any) => {
      this.intervals.delete(id);
    };

    // Mock Date.now
    Date.now = () => this.mockTime;

    // Mock Date constructor to use mock time
    const OriginalDate = Date;
    global.Date = class extends OriginalDate {
      constructor(...args: any[]) {
        if (args.length === 0) {
          super(this.mockTime);
        } else {
          super(...args);
        }
      }
      
      static now() {
        return this.mockTime;
      }
    } as any;
  }

  // Uninstall time mocks
  uninstall() {
    if (!this.isInstalled) return;
    
    this.isInstalled = false;
    
    global.setTimeout = this.originalSetTimeout;
    global.setInterval = this.originalSetInterval;
    global.clearTimeout = this.originalClearTimeout;
    global.clearInterval = this.originalClearInterval;
    Date.now = this.originalDateNow;
    
    // Restore original Date constructor
    const OriginalDate = Date;
    global.Date = OriginalDate;
    
    this.timeouts.clear();
    this.intervals.clear();
  }

  // Advance time by milliseconds
  advanceTime(milliseconds: number) {
    const newTime = this.mockTime + milliseconds;
    return this.setTime(newTime);
  }

  // Set absolute time
  setTime(time: number) {
    this.mockTime = time;
    
    const executedCallbacks: Function[] = [];

    // Execute timeouts that should have fired
    for (const [id, timeout] of this.timeouts.entries()) {
      if (timeout.time <= this.mockTime) {
        executedCallbacks.push(timeout.callback);
        this.timeouts.delete(id);
      }
    }

    // Execute intervals that should have fired
    for (const [id, interval] of this.intervals.entries()) {
      const timeSinceLastRun = this.mockTime - interval.lastRun;
      if (timeSinceLastRun >= interval.interval) {
        const runCount = Math.floor(timeSinceLastRun / interval.interval);
        for (let i = 0; i < runCount; i++) {
          executedCallbacks.push(interval.callback);
        }
        interval.lastRun = this.mockTime;
      }
    }

    // Execute callbacks
    executedCallbacks.forEach(callback => {
      try {
        callback();
      } catch (error) {
        console.error('Error in mocked timer callback:', error);
      }
    });

    return executedCallbacks.length;
  }

  // Get current mock time
  getCurrentTime(): number {
    return this.mockTime;
  }

  // Get pending timeouts
  getPendingTimeouts(): Array<{ id: number; time: number; remaining: number }> {
    return Array.from(this.timeouts.values()).map(timeout => ({
      id: timeout.id,
      time: timeout.time,
      remaining: Math.max(0, timeout.time - this.mockTime)
    }));
  }

  // Get active intervals
  getActiveIntervals(): Array<{ id: number; interval: number; lastRun: number; nextRun: number }> {
    return Array.from(this.intervals.values()).map(interval => ({
      id: interval.id,
      interval: interval.interval,
      lastRun: interval.lastRun,
      nextRun: interval.lastRun + interval.interval
    }));
  }

  // Clear all timers
  clearAllTimers() {
    this.timeouts.clear();
    this.intervals.clear();
  }

  // Reset to current real time
  reset() {
    this.clearAllTimers();
    this.mockTime = this.originalDateNow();
  }
}

// Cron expression parser and scheduler mock
export class CronMockManager {
  private cronJobs: Map<string, { expression: string; callback: Function; lastRun: number | null }> = new Map();
  private timeMock: TimeMockManager;

  constructor(timeMock: TimeMockManager) {
    this.timeMock = timeMock;
  }

  // Schedule a cron job
  schedule(name: string, expression: string, callback: Function) {
    this.cronJobs.set(name, {
      expression,
      callback,
      lastRun: null
    });
  }

  // Unschedule a cron job
  unschedule(name: string) {
    this.cronJobs.delete(name);
  }

  // Get all scheduled jobs
  getJobs() {
    return Array.from(this.cronJobs.entries()).map(([name, job]) => ({
      name,
      expression: job.expression,
      lastRun: job.lastRun
    }));
  }

  // Simulate cron execution at current time
  triggerCron(cronExpression?: string) {
    const currentTime = this.timeMock.getCurrentTime();
    const executedJobs: string[] = [];

    for (const [name, job] of this.cronJobs.entries()) {
      if (!cronExpression || job.expression === cronExpression) {
        if (this.shouldRunCronJob(job, currentTime)) {
          try {
            job.callback();
            job.lastRun = currentTime;
            executedJobs.push(name);
          } catch (error) {
            console.error(`Error in cron job ${name}:`, error);
          }
        }
      }
    }

    return executedJobs;
  }

  // Trigger specific cron job by name
  triggerJob(name: string) {
    const job = this.cronJobs.get(name);
    if (job) {
      try {
        job.callback();
        job.lastRun = this.timeMock.getCurrentTime();
        return true;
      } catch (error) {
        console.error(`Error in cron job ${name}:`, error);
        return false;
      }
    }
    return false;
  }

  private shouldRunCronJob(job: { expression: string; lastRun: number | null }, currentTime: number): boolean {
    // Simple cron simulation - in real scenario would parse cron expression
    // For testing, we'll simulate minute-based execution
    if (job.expression.includes('* * * * *')) { // Every minute
      return job.lastRun === null || (currentTime - job.lastRun) >= 60000;
    }
    
    if (job.expression.includes('*/5 * * * *')) { // Every 5 minutes
      return job.lastRun === null || (currentTime - job.lastRun) >= 300000;
    }
    
    // Default to every minute for testing
    return job.lastRun === null || (currentTime - job.lastRun) >= 60000;
  }

  clearAll() {
    this.cronJobs.clear();
  }
}

// Test scenario generators
export const createTimeScenarios = (timeMock: TimeMockManager, cronMock: CronMockManager) => {
  return {
    // Simulate 1 minute passing
    oneMinutePasses: () => {
      return timeMock.advanceTime(60000);
    },

    // Simulate 5 minutes passing
    fiveMinutesPasses: () => {
      return timeMock.advanceTime(300000);
    },

    // Simulate 1 hour passing
    oneHourPasses: () => {
      return timeMock.advanceTime(3600000);
    },

    // Simulate heartbeat interval (60 seconds)
    heartbeatInterval: () => {
      return timeMock.advanceTime(60000);
    },

    // Simulate timeout threshold (300 seconds)
    timeoutThreshold: () => {
      return timeMock.advanceTime(300000);
    },

    // Simulate Edge Function cron execution (every minute)
    cronExecution: () => {
      timeMock.advanceTime(60000);
      return cronMock.triggerCron('* * * * *');
    },

    // Simulate system clock changes
    clockSkew: (offsetMs: number) => {
      const currentTime = timeMock.getCurrentTime();
      timeMock.setTime(currentTime + offsetMs);
    },

    // Simulate daylight saving time change
    daylightSaving: (forward: boolean = true) => {
      const offset = forward ? 3600000 : -3600000; // 1 hour
      const currentTime = timeMock.getCurrentTime();
      timeMock.setTime(currentTime + offset);
    }
  };
};

// Export singleton instances
export const timeMockManager = new TimeMockManager();
export const cronMockManager = new CronMockManager(timeMockManager);

// Setup function for time mocks
export const setupTimeMocks = () => {
  timeMockManager.install();
  const scenarios = createTimeScenarios(timeMockManager, cronMockManager);
  
  return {
    time: timeMockManager,
    cron: cronMockManager,
    scenarios
  };
};

// Cleanup function
export const cleanupTimeMocks = () => {
  cronMockManager.clearAll();
  timeMockManager.uninstall();
  timeMockManager.reset();
};

// Jest helpers for time-based testing
export const timeTestHelpers = {
  // Run test with time control
  withTimeControl: (testFn: (timeControl: ReturnType<typeof setupTimeMocks>) => Promise<void>) => {
    return async () => {
      const timeControl = setupTimeMocks();
      try {
        await testFn(timeControl);
      } finally {
        cleanupTimeMocks();
      }
    };
  },

  // Wait for all pending timers in tests
  flushTimers: async () => {
    if (timeMockManager.getCurrentTime) {
      // Advance time to trigger all pending timers
      const pendingTimeouts = timeMockManager.getPendingTimeouts();
      if (pendingTimeouts.length > 0) {
        const maxTime = Math.max(...pendingTimeouts.map(t => t.time));
        timeMockManager.setTime(maxTime + 1);
      }
    }
  }
};
/**
 * Jest Setup for Supabase Monitoring Service Tests
 * Global configuration and utilities for all test suites
 */

import { setupAllMocks, cleanupAllMocks } from './utils';

// Global test setup
beforeAll(async () => {
  // Setup console capture for cleaner test output
  global.console = {
    ...console,
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  };
});

beforeEach(() => {
  // Clear all mocks before each test
  jest.clearAllMocks();
  
  // Setup environment variables
  process.env.NODE_ENV = 'test';
  process.env.JEST_WORKER_ID = process.env.JEST_WORKER_ID || '1';
});

afterEach(() => {
  // Cleanup after each test
  cleanupAllMocks();
  
  // Reset modules
  jest.resetModules();
});

afterAll(() => {
  // Final cleanup
  cleanupAllMocks();
});

// Global error handlers
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

// Custom Jest matchers
expect.extend({
  toBeValidTimestamp(received: string) {
    const pass = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(received) && 
                  !isNaN(Date.parse(received));
    
    if (pass) {
      return {
        message: () => `expected ${received} not to be a valid ISO 8601 timestamp`,
        pass: true,
      };
    } else {
      return {
        message: () => `expected ${received} to be a valid ISO 8601 timestamp`,
        pass: false,
      };
    }
  },
  
  toBeValidServiceId(received: string) {
    const pass = typeof received === 'string' && 
                 received.length > 0 && 
                 /^[a-z0-9-_]+$/.test(received);
    
    if (pass) {
      return {
        message: () => `expected ${received} not to be a valid service ID`,
        pass: true,
      };
    } else {
      return {
        message: () => `expected ${received} to be a valid service ID (lowercase, alphanumeric, hyphens, underscores)`,
        pass: false,
      };
    }
  },
  
  toBeValidHealthStatus(received: string) {
    const validStatuses = ['healthy', 'unhealthy', 'degraded', 'error', 'timeout'];
    const pass = validStatuses.includes(received);
    
    if (pass) {
      return {
        message: () => `expected ${received} not to be a valid health status`,
        pass: true,
      };
    } else {
      return {
        message: () => `expected ${received} to be one of: ${validStatuses.join(', ')}`,
        pass: false,
      };
    }
  },
  
  toHaveValidHeartbeatStructure(received: any) {
    const requiredFields = [
      'service_id',
      'timestamp',
      'status',
      'health_check',
      'metrics',
      'metadata'
    ];
    
    const missingFields = requiredFields.filter(field => !(field in received));
    const hasValidTimestamp = typeof received.timestamp === 'string' && 
                             !isNaN(Date.parse(received.timestamp));
    const hasValidStatus = ['healthy', 'unhealthy', 'degraded', 'error', 'timeout'].includes(received.status);
    
    const pass = missingFields.length === 0 && hasValidTimestamp && hasValidStatus;
    
    if (pass) {
      return {
        message: () => `expected heartbeat not to have valid structure`,
        pass: true,
      };
    } else {
      const errors = [];
      if (missingFields.length > 0) {
        errors.push(`missing fields: ${missingFields.join(', ')}`);
      }
      if (!hasValidTimestamp) {
        errors.push('invalid timestamp');
      }
      if (!hasValidStatus) {
        errors.push('invalid status');
      }
      
      return {
        message: () => `expected heartbeat to have valid structure. Issues: ${errors.join('; ')}`,
        pass: false,
      };
    }
  }
});

// Extend Jest matchers type definitions
declare global {
  namespace jest {
    interface Matchers<R> {
      toBeValidTimestamp(): R;
      toBeValidServiceId(): R;
      toBeValidHealthStatus(): R;
      toHaveValidHeartbeatStructure(): R;
    }
  }
}

// Test utilities
global.testUtils = {
  // Async test helper
  async waitFor(condition: () => boolean | Promise<boolean>, timeout: number = 5000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await condition()) {
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(`Condition not met within ${timeout}ms`);
  },
  
  // Mock timer helper
  mockTime(time?: number): void {
    const mockDate = time ? new Date(time) : new Date('2024-01-26T10:30:00.000Z');
    jest.useFakeTimers();
    jest.setSystemTime(mockDate);
  },
  
  restoreTime(): void {
    jest.useRealTimers();
  },
  
  // Random data generators
  randomServiceId(): string {
    return `test-service-${Math.random().toString(36).substr(2, 9)}`;
  },
  
  randomPort(): number {
    return Math.floor(Math.random() * 1000) + 3000;
  },
  
  // Validation helpers
  isValidUUID(str: string): boolean {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(str);
  }
};

// Type declarations
declare global {
  var testUtils: {
    waitFor(condition: () => boolean | Promise<boolean>, timeout?: number): Promise<void>;
    mockTime(time?: number): void;
    restoreTime(): void;
    randomServiceId(): string;
    randomPort(): number;
    isValidUUID(str: string): boolean;
  };
}

// Export for use in tests
export {};
/**
 * AGENT 5: Mock Infrastructure Builder
 * Central export for all mock utilities and test infrastructure
 */

// Re-export all mock utilities
export * from './supabase-mocks';
export * from './system-mocks';
export * from './http-mocks';
export * from './time-mocks';
export * from './test-fixtures';

// Combined setup functions
import { setupSystemMocks, cleanupSystemMocks } from './system-mocks';
import { setupHTTPMocks, cleanupHTTPMocks } from './http-mocks';
import { setupTimeMocks, cleanupTimeMocks } from './time-mocks';
import { mockSupabase } from './supabase-mocks';
import { testDataGenerator } from './test-fixtures';

// Master setup function for all mocks
export const setupAllMocks = () => {
  const systemMocks = setupSystemMocks();
  const httpMocks = setupHTTPMocks();
  const timeMocks = setupTimeMocks();
  
  return {
    system: systemMocks,
    http: httpMocks,
    time: timeMocks,
    supabase: mockSupabase,
    testData: testDataGenerator
  };
};

// Master cleanup function
export const cleanupAllMocks = () => {
  cleanupSystemMocks();
  cleanupHTTPMocks();
  cleanupTimeMocks();
  mockSupabase.resetMocks();
  testDataGenerator.reset();
};

// Test environment setup helper
export const setupTestEnvironment = async () => {
  // Setup all mocks
  const mocks = setupAllMocks();
  
  // Set test environment variables
  const originalEnv = { ...process.env };
  process.env = {
    ...process.env,
    NODE_ENV: 'test',
    SUPABASE_URL: 'https://test-project.supabase.co',
    SUPABASE_ANON_KEY: 'test-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    SLACK_WEBHOOK_URL: 'https://hooks.slack.com/test-webhook',
    SERVICE_ID: 'test-service',
    SERVICE_NAME: 'Test Service',
    HEALTH_ENDPOINT: 'http://localhost:3000/health',
    HEARTBEAT_INTERVAL: '60000',
    DEBUG: 'true'
  };
  
  return {
    mocks,
    cleanup: () => {
      cleanupAllMocks();
      process.env = originalEnv;
    }
  };
};

// Common test patterns
export const testPatterns = {
  // Test a function with mock setup and cleanup
  withMocks: <T extends any[], R>(
    testFn: (...args: T) => R | Promise<R>
  ) => {
    return async (...args: T): Promise<R> => {
      const env = await setupTestEnvironment();
      try {
        return await testFn(...args);
      } finally {
        env.cleanup();
      }
    };
  },

  // Test with specific mock configurations
  withMockConfig: <T extends any[], R>(
    mockConfig: (mocks: ReturnType<typeof setupAllMocks>) => void,
    testFn: (mocks: ReturnType<typeof setupAllMocks>, ...args: T) => R | Promise<R>
  ) => {
    return async (...args: T): Promise<R> => {
      const env = await setupTestEnvironment();
      try {
        mockConfig(env.mocks);
        return await testFn(env.mocks, ...args);
      } finally {
        env.cleanup();
      }
    };
  },

  // Test with time control
  withTimeControl: <T extends any[], R>(
    testFn: (timeControl: ReturnType<typeof setupTimeMocks>, ...args: T) => R | Promise<R>
  ) => {
    return async (...args: T): Promise<R> => {
      const timeControl = setupTimeMocks();
      try {
        return await testFn(timeControl, ...args);
      } finally {
        cleanupTimeMocks();
      }
    };
  }
};

// Jest setup helpers
export const jestSetup = {
  // Global setup for Jest
  setupFilesAfterEnv: () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    afterEach(() => {
      cleanupAllMocks();
    });
  },

  // Custom matchers for testing
  customMatchers: {
    // Check if Supabase was called with correct data
    toHaveBeenCalledWithSupabaseData: (received: jest.Mock, expectedData: any) => {
      const calls = received.mock.calls;
      const matchingCall = calls.find(call => {
        const callData = call[0];
        return JSON.stringify(callData).includes(JSON.stringify(expectedData));
      });
      
      return {
        pass: !!matchingCall,
        message: () => `Expected Supabase to be called with data: ${JSON.stringify(expectedData)}`
      };
    },

    // Check if HTTP request was made to specific endpoint
    toHaveRequestedEndpoint: (httpMock: any, endpoint: string) => {
      const history = httpMock.getRequestHistory();
      const hasRequest = history.some((req: any) => req.url.includes(endpoint));
      
      return {
        pass: hasRequest,
        message: () => `Expected HTTP request to endpoint: ${endpoint}`
      };
    },

    // Check if time advanced properly
    toHaveAdvancedTime: (timeMock: any, expectedMs: number) => {
      const currentTime = timeMock.getCurrentTime();
      const startTime = currentTime - expectedMs;
      
      return {
        pass: currentTime > startTime,
        message: () => `Expected time to have advanced by ${expectedMs}ms`
      };
    }
  }
};

// Export default configuration
export const defaultMockConfig = {
  supabase: {
    url: 'https://test-project.supabase.co',
    anonKey: 'test-anon-key',
    serviceRoleKey: 'test-service-role-key'
  },
  slack: {
    webhookUrl: 'https://hooks.slack.com/test-webhook'
  },
  services: {
    defaultCount: 3,
    healthyRatio: 0.9
  },
  heartbeats: {
    interval: 60000,
    timeout: 300000
  }
};
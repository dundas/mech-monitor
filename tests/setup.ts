/// <reference types="jest" />

// Mock console methods during tests
(global as any).console = {
  ...console,
  log: jest.fn(),
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

// Mock fetch globally
(global as any).fetch = jest.fn();

// Mock AbortController for Node.js compatibility
if (typeof AbortController === 'undefined') {
  (global as any).AbortController = class {
    signal = { aborted: false };
    abort() {
      this.signal.aborted = true;
    }
  };
}

// Clear all mocks before each test
beforeEach(() => {
  jest.clearAllMocks();
  // Reset fetch mock
  ((global as any).fetch as jest.Mock).mockReset();
});

// Test environment variables
process.env.NODE_ENV = 'test';
process.env.MONGODB_DATA_API_KEY = 'test-api-key';
process.env.MONGODB_APP_ID = 'test-app-id';
process.env.MONGODB_CLUSTER = 'test-cluster';
process.env.MONGODB_DATABASE = 'mech-monitor-test';
process.env.NOTIFICATION_WEBHOOK = 'https://hooks.slack.com/test-webhook';

export {};
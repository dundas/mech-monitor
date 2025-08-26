/**
 * Global Test Setup
 * Initializes test environment, databases, and shared resources
 */

const { MongoMemoryServer } = require('mongodb-memory-server');
const path = require('path');
const fs = require('fs');

module.exports = async () => {
  console.log('🚀 Setting up global test environment...');
  
  // Set test environment variables
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'error'; // Suppress logs during testing
  
  // Start in-memory MongoDB for integration tests
  if (!global.__MONGO_SERVER__) {
    try {
      const mongoServer = await MongoMemoryServer.create({
        instance: {
          dbName: 'mech-monitor-test',
          port: 27017, // Use standard port for consistency
        },
        binary: {
          version: '6.0.0',
        },
      });
      
      global.__MONGO_SERVER__ = mongoServer;
      global.__MONGO_URI__ = mongoServer.getUri();
      
      // Set environment variables for tests
      process.env.MONGODB_URI = global.__MONGO_URI__;
      process.env.MONGODB_DATABASE = 'mech-monitor-test';
      
      console.log(`✅ MongoDB test server started: ${global.__MONGO_URI__}`);
    } catch (error) {
      console.error('❌ Failed to start MongoDB test server:', error);
      // Continue with mocked MongoDB for basic unit tests
    }
  }
  
  // Set up test tokens for authentication testing
  process.env.TOKEN_TEST_SERVICE = 'test-token-123';
  process.env.TOKEN_MECH_QUEUE = 'queue-service-token';
  process.env.TOKEN_MECH_LLM = 'llm-service-token';
  process.env.TOKEN_MECH_INDEXER = 'indexer-service-token';
  
  // Mock Slack webhook for testing
  process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/test-webhook-url';
  process.env.NOTIFICATION_WEBHOOK = 'https://hooks.slack.com/test-webhook-url';
  
  // Performance monitoring setup
  global.__TEST_START_TIME__ = Date.now();
  global.__TEST_PERFORMANCE__ = {
    suites: {},
    totalTests: 0,
    failedTests: 0,
  };
  
  // Create directories for test artifacts
  const testArtifactsDir = path.join(__dirname, '../../test-artifacts');
  if (!fs.existsSync(testArtifactsDir)) {
    fs.mkdirSync(testArtifactsDir, { recursive: true });
  }
  
  // Set up performance monitoring
  const originalConsoleTime = console.time;
  const originalConsoleTimeEnd = console.timeEnd;
  
  console.time = (label) => {
    global.__TEST_PERFORMANCE__.suites[label] = { start: Date.now() };
    return originalConsoleTime(label);
  };
  
  console.timeEnd = (label) => {
    if (global.__TEST_PERFORMANCE__.suites[label]) {
      global.__TEST_PERFORMANCE__.suites[label].end = Date.now();
      global.__TEST_PERFORMANCE__.suites[label].duration = 
        global.__TEST_PERFORMANCE__.suites[label].end - 
        global.__TEST_PERFORMANCE__.suites[label].start;
    }
    return originalConsoleTimeEnd(label);
  };
  
  // Mock external services for testing
  global.__EXTERNAL_SERVICE_MOCKS__ = {
    slack: {
      webhook: jest.fn().mockResolvedValue({ ok: true }),
      sendMessage: jest.fn().mockResolvedValue(true),
    },
    http: {
      get: jest.fn(),
      post: jest.fn(),
    },
  };
  
  // Set up test database connection pool limits
  process.env.MONGODB_MAX_POOL_SIZE = '5';
  process.env.MONGODB_MIN_POOL_SIZE = '1';
  
  // Configure test timeouts
  jest.setTimeout(30000); // 30 seconds default timeout
  
  console.log('✅ Global test environment setup complete');
  
  // Return configuration for tests
  return {
    mongoUri: global.__MONGO_URI__,
    testStartTime: global.__TEST_START_TIME__,
  };
};
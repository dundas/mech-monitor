/**
 * Enhanced Jest Configuration
 * Optimized for parallel execution, coverage reporting, and performance
 */

module.exports = {
  // Extend base configuration
  ...require('./jest.config.js'),
  
  // Parallel execution settings
  maxWorkers: '50%', // Use 50% of available CPU cores
  maxConcurrency: 10, // Maximum concurrent test suites
  
  // Enhanced coverage configuration
  collectCoverageFrom: [
    'src/**/*.{ts,js}',
    '!src/**/*.d.ts',
    '!src/types/index.ts',
    '!src/**/*.test.{ts,js}',
    '!src/**/__tests__/**',
    '!coverage/**',
    '!node_modules/**',
  ],
  
  coverageThreshold: {
    global: {
      branches: 85,
      functions: 85,
      lines: 85,
      statements: 85,
    },
    'src/lib/*.ts': {
      branches: 90,
      functions: 90,
      lines: 90,
      statements: 90,
    },
    'src/monitor.js': {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
  
  coverageReporters: [
    'text',
    'text-summary',
    'lcov',
    'html',
    'json',
    'json-summary',
  ],
  
  // Performance optimizations
  cache: true,
  cacheDirectory: '<rootDir>/node_modules/.cache/jest',
  
  // Test categorization with different configurations
  projects: [
    {
      displayName: 'unit',
      testMatch: ['<rootDir>/tests/unit/**/*.test.ts'],
      testTimeout: 10000,
      setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
    },
    {
      displayName: 'integration',
      testMatch: ['<rootDir>/tests/integration/**/*.test.ts'],
      testTimeout: 30000,
      setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
    },
    {
      displayName: 'performance',
      testMatch: ['<rootDir>/tests/performance/**/*.test.ts'],
      testTimeout: 60000,
      setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
      maxWorkers: 1, // Run performance tests serially
    },
    {
      displayName: 'e2e',
      testMatch: ['<rootDir>/tests/e2e/**/*.test.ts'],
      testTimeout: 120000,
      setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
      maxWorkers: 1, // Run e2e tests serially
    },
  ],
  
  // Enhanced reporting
  reporters: [
    'default',
    [
      'jest-html-reporters',
      {
        publicPath: './coverage/html-report',
        filename: 'test-report.html',
        openReport: false,
        expand: true,
        pageTitle: 'Mech Monitor Test Report',
        logoImgPath: undefined,
        hideIcon: false,
      },
    ],
    [
      'jest-junit',
      {
        outputDirectory: './coverage',
        outputName: 'junit.xml',
        ancestorSeparator: ' › ',
        uniqueOutputName: 'false',
        suiteNameTemplate: '{displayName}: {filepath}',
        classNameTemplate: '{classname}',
        titleTemplate: '{title}',
      },
    ],
  ],
  
  // Error handling
  bail: 0, // Don't stop on first failure
  verbose: true,
  
  // Global test setup and teardown
  globalSetup: '<rootDir>/tests/config/global-setup.js',
  globalTeardown: '<rootDir>/tests/config/global-teardown.js',
  
  // Mock configurations
  clearMocks: true,
  resetMocks: true,
  restoreMocks: true,
  
  // Transform configuration for better performance
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      tsconfig: {
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
      },
      isolatedModules: true,
      // Disable type checking in tests for performance
      diagnostics: false,
    }],
  },
  
  // Watch mode optimizations
  watchPlugins: [
    'jest-watch-typeahead/filename',
    'jest-watch-typeahead/testname',
  ],
  
  // Custom test environment for better isolation
  testEnvironmentOptions: {
    NODE_ENV: 'test',
  },
  
  // Performance monitoring
  notify: false,
  notifyMode: 'failure-change',
  
  // Snapshot configuration
  updateSnapshot: process.env.CI ? false : true,
  
  // Module path mapping
  moduleNameMapping: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@tests/(.*)$': '<rootDir>/tests/$1',
  },
  
  // Test result processor for custom metrics
  testResultsProcessor: '<rootDir>/tests/config/results-processor.js',
  
  // Custom matchers
  setupFilesAfterEnv: [
    '<rootDir>/tests/setup.ts',
    '<rootDir>/tests/config/custom-matchers.js',
  ],
  
  // Error on deprecated features
  errorOnDeprecated: true,
  
  // Fail tests on console errors/warnings in CI
  ...(process.env.CI && {
    setupFilesAfterEnv: [
      '<rootDir>/tests/setup.ts',
      '<rootDir>/tests/config/console-fail.js',
    ],
  }),
};
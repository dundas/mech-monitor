/**
 * Jest Configuration for Supabase Monitoring Service Tests
 * Optimized for multi-agent testing workflow
 */

module.exports = {
  displayName: 'Supabase Monitoring Service Tests',
  testEnvironment: 'node',
  
  // Test file patterns
  testMatch: [
    '<rootDir>/tests/supabase/**/*.test.{js,ts}',
    '<rootDir>/tests/supabase/**/*.spec.{js,ts}'
  ],
  
  // Setup files
  setupFilesAfterEnv: [
    '<rootDir>/tests/supabase/setup.ts'
  ],
  
  // TypeScript configuration
  preset: 'ts-jest',
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      useESM: false,
      tsconfig: {
        compilerOptions: {
          module: 'commonjs',
          target: 'es2020',
          lib: ['es2020'],
          moduleResolution: 'node',
          esModuleInterop: true,
          allowSyntheticDefaultImports: true,
          skipLibCheck: true,
          resolveJsonModule: true
        }
      }
    }]
  },
  
  // Module name mapping
  moduleNameMapping: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@tests/(.*)$': '<rootDir>/tests/$1',
    '^@utils/(.*)$': '<rootDir>/tests/supabase/utils/$1'
  },
  
  // Coverage configuration
  collectCoverage: true,
  collectCoverageFrom: [
    'heartbeat-sdk/**/*.{js,ts}',
    'supabase/functions/**/*.{js,ts}',
    '!**/*.d.ts',
    '!**/node_modules/**',
    '!**/coverage/**'
  ],
  coverageDirectory: 'coverage/supabase',
  coverageReporters: [
    'text',
    'lcov',
    'html',
    'json-summary'
  ],
  coverageThreshold: {
    global: {
      branches: 85,
      functions: 90,
      lines: 90,
      statements: 90
    }
  },
  
  // Test categorization by projects
  projects: [
    {
      displayName: 'SDK Tests (Agent 1)',
      testMatch: ['<rootDir>/tests/supabase/sdk/**/*.test.{js,ts}'],
      setupFilesAfterEnv: ['<rootDir>/tests/supabase/setup.ts']
    },
    {
      displayName: 'Edge Function Tests (Agent 2)',
      testMatch: ['<rootDir>/tests/supabase/edge-function/**/*.test.{js,ts}'],
      setupFilesAfterEnv: ['<rootDir>/tests/supabase/setup.ts']
    },
    {
      displayName: 'Integration Tests (Agent 3)',
      testMatch: ['<rootDir>/tests/supabase/integration/**/*.test.{js,ts}'],
      setupFilesAfterEnv: ['<rootDir>/tests/supabase/setup.ts']
    },
    {
      displayName: 'Database Tests (Agent 4)',
      testMatch: ['<rootDir>/tests/supabase/database/**/*.test.{js,ts}'],
      setupFilesAfterEnv: ['<rootDir>/tests/supabase/setup.ts']
    }
  ],
  
  // Performance settings
  maxWorkers: '50%',
  testTimeout: 30000,
  
  // Reporter configuration
  reporters: [
    'default',
    ['jest-html-reporters', {
      publicPath: './coverage/supabase',
      filename: 'test-report.html',
      expand: true
    }],
    ['jest-junit', {
      outputDirectory: './coverage/supabase',
      outputName: 'junit.xml'
    }]
  ],
  
  // Global configuration
  globals: {
    'ts-jest': {
      isolatedModules: true
    }
  },
  
  // Verbose output for debugging
  verbose: true,
  
  // Clear mocks between tests
  clearMocks: true,
  restoreMocks: true,
  resetMocks: true,
  
  // Error handling
  errorOnDeprecated: true,
  
  // Watch mode configuration
  watchPlugins: [
    'jest-watch-typeahead/filename',
    'jest-watch-typeahead/testname'
  ]
};
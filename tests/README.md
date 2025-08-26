# Mech Monitor Test Suite

Comprehensive test suite for the Mech Monitor service, covering unit tests, integration tests, and end-to-end workflows.

## Test Structure

```
tests/
├── setup.ts                 # Global test setup and configuration
├── utils/                   # Test utilities and helpers
│   ├── mocks.ts            # Mock implementations and factories
│   ├── fixtures.ts         # Test data fixtures
│   └── helpers.ts          # Test helper functions
├── unit/                   # Unit tests for individual components
│   ├── mongodb.test.ts     # MongoDB client tests
│   ├── health-check.test.ts # Health checker tests
│   ├── heartbeat.test.ts   # Heartbeat processor tests
│   ├── slack.test.ts       # Slack integration tests
│   ├── services.test.ts    # Service configuration tests
│   └── monitor.test.ts     # API endpoints tests
└── integration/            # Integration tests
    ├── health-monitoring.test.ts  # End-to-end health monitoring
    └── api-workflows.test.ts      # API workflow tests
```

## Test Categories

### Unit Tests

Individual component testing with mocked dependencies:

- **MongoDB Operations** (`mongodb.test.ts`): Database CRUD operations, aggregations, and error handling
- **Health Check Logic** (`health-check.test.ts`): Service health detection, retry logic, incident creation
- **Heartbeat Processing** (`heartbeat.test.ts`): Token validation, threshold detection, timeout monitoring
- **Slack Integration** (`slack.test.ts`): Notification formatting, webhook handling, alert types
- **Service Configuration** (`services.test.ts`): Configuration validation, token management
- **API Endpoints** (`monitor.test.ts`): HTTP request/response handling, routing, caching

### Integration Tests

Multi-component workflow testing with realistic data flow:

- **Health Monitoring Workflows** (`health-monitoring.test.ts`): Complete monitoring cycles
- **API Workflows** (`api-workflows.test.ts`): End-to-end API interactions

## Running Tests

### Quick Start

```bash
# Run all tests
npm test

# Run with coverage
npm run test:coverage

# Watch mode for development
npm run test:watch
```

### Using the Test Runner Script

```bash
# Run all tests with detailed reporting
./scripts/run-tests.sh

# Run specific test suites
./scripts/run-tests.sh unit
./scripts/run-tests.sh integration
./scripts/run-tests.sh coverage

# Run tests for specific components
./scripts/run-tests.sh mongodb
./scripts/run-tests.sh health
./scripts/run-tests.sh heartbeat
./scripts/run-tests.sh slack
./scripts/run-tests.sh api

# CI mode (for automated builds)
./scripts/run-tests.sh ci
```

### Test Commands Reference

| Command | Description |
|---------|-------------|
| `npm test` | Run all tests |
| `npm run test:unit` | Run unit tests only |
| `npm run test:integration` | Run integration tests only |
| `npm run test:coverage` | Generate coverage report |
| `npm run test:watch` | Interactive watch mode |
| `npm run test:ci` | CI mode (coverage + no watch) |

## Test Configuration

### Jest Configuration (`jest.config.js`)

- **Environment**: Node.js environment for Cloudflare Workers testing
- **Test Patterns**: `**/__tests__/**/*.test.ts` and `**/*.test.ts`
- **Coverage**: Collects from `src/**/*.ts` excluding type definitions
- **Setup**: Runs `tests/setup.ts` before each test file
- **Timeout**: 10 second timeout for async operations

### Environment Variables

Test environment variables are set in `tests/setup.ts`:

```typescript
process.env.MONGODB_DATA_API_KEY = 'test-api-key';
process.env.MONGODB_APP_ID = 'test-app-id';
process.env.MONGODB_CLUSTER = 'test-cluster';
process.env.MONGODB_DATABASE = 'mech-monitor-test';
process.env.NOTIFICATION_WEBHOOK = 'https://hooks.slack.com/test-webhook';
```

## Test Utilities

### Mocks (`tests/utils/mocks.ts`)

- **MockKVNamespace**: Cloudflare Workers KV mock
- **Mock Factories**: Generate test data objects
- **HTTP Response Mocks**: Mock fetch responses
- **MongoDB Response Mocks**: Mock database operations

### Fixtures (`tests/utils/fixtures.ts`)

- **Service Configurations**: Test service definitions
- **Health Responses**: Various health check response scenarios
- **Heartbeat Requests**: Valid and invalid heartbeat data
- **Test Scenarios**: Common monitoring scenarios

### Helpers (`tests/utils/helpers.ts`)

- **Time Manipulation**: Date/time utilities
- **Async Helpers**: Promise handling utilities
- **Custom Matchers**: Jest matcher extensions
- **Database State Management**: Integration test data management

## Test Coverage

Coverage targets:

- **Statements**: > 90%
- **Branches**: > 85%
- **Functions**: > 90%
- **Lines**: > 90%

### Coverage Reports

Coverage reports are generated in multiple formats:

- **Text**: Console output during test runs
- **HTML**: `coverage/index.html` for detailed browsing
- **LCOV**: `coverage/lcov.info` for CI integration

## Writing Tests

### Unit Test Structure

```typescript
import { ComponentUnderTest } from '../../src/lib/component';
import { createMockEnv, mockMongoSuccess } from '../utils/mocks';

describe('ComponentUnderTest', () => {
  let component: ComponentUnderTest;
  let mockDependency: jest.Mocked<Dependency>;

  beforeEach(() => {
    // Setup mocks and component
    mockDependency = createMockDependency();
    component = new ComponentUnderTest(mockDependency);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('methodUnderTest', () => {
    it('should handle normal case', async () => {
      // Arrange
      mockDependency.someMethod.mockResolvedValue(expectedValue);

      // Act
      const result = await component.methodUnderTest(input);

      // Assert
      expect(result).toEqual(expectedOutput);
      expect(mockDependency.someMethod).toHaveBeenCalledWith(input);
    });

    it('should handle error case', async () => {
      // Arrange
      mockDependency.someMethod.mockRejectedValue(new Error('Test error'));

      // Act & Assert
      await expect(component.methodUnderTest(input)).rejects.toThrow('Test error');
    });
  });
});
```

### Integration Test Structure

```typescript
import { DatabaseState } from '../utils/helpers';

describe('Integration: Feature Flow', () => {
  let dbState: DatabaseState;
  let env: any;

  beforeEach(() => {
    dbState = new DatabaseState();
    env = createMockEnv();
    
    // Setup test data in database state
    dbState.addDocument('collection', testData);
  });

  afterEach(() => {
    dbState.clear();
  });

  it('should complete full workflow', async () => {
    // Test multi-component interaction
    const result = await performWorkflow(input);
    
    // Verify database state changes
    const documents = dbState.findDocuments('collection');
    expect(documents).toHaveLength(expectedCount);
  });
});
```

## Best Practices

### Test Naming

- **Descriptive**: Tests should clearly describe what they're testing
- **Behavior-Focused**: Focus on behavior, not implementation details
- **Consistent**: Use consistent naming patterns across test files

### Test Organization

- **Group Related Tests**: Use `describe` blocks to group related functionality
- **One Assertion Per Test**: Each test should verify one specific behavior
- **Setup and Teardown**: Use `beforeEach`/`afterEach` for consistent test state

### Mocking Strategy

- **Mock Dependencies**: Mock external dependencies to isolate units
- **Real Data Flow**: Use realistic data in integration tests
- **Error Scenarios**: Test both success and failure paths

### Async Testing

- **Proper Awaiting**: Always await async operations in tests
- **Promise Handling**: Test both resolved and rejected promises
- **Timeout Handling**: Use appropriate timeouts for long operations

## Troubleshooting

### Common Issues

1. **MongoDB Mock Issues**: Ensure fetch mock is properly configured
2. **Async Test Failures**: Check for unhandled promises
3. **Mock Cleanup**: Ensure mocks are reset between tests
4. **Type Errors**: Verify TypeScript types in test files

### Debug Mode

Run tests with detailed output:

```bash
npx jest --verbose --no-cache
```

### Memory Issues

For large test suites:

```bash
npx jest --runInBand --logHeapUsage
```

## CI/CD Integration

### GitHub Actions

```yaml
- name: Run Tests
  run: |
    npm ci
    ./scripts/run-tests.sh ci

- name: Upload Coverage
  uses: codecov/codecov-action@v3
  with:
    file: ./coverage/lcov.info
```

### Test Reports

The test runner generates reports compatible with:

- **Jest HTML Reporter**: Detailed HTML reports
- **JUnit XML**: CI/CD integration
- **Coverage Reports**: Multiple format support

---

For more information about specific test files or testing patterns, see the individual test files and their inline documentation.
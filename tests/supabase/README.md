# Supabase Monitoring Service - Multi-Agent Test Suite

This directory contains a comprehensive test suite for the new Supabase-based monitoring service, developed using a coordinated multi-agent approach.

## Architecture Overview

The new monitoring system consists of:

1. **Heartbeat SDK** (`heartbeat-sdk/index.js`) - Node.js SDK for sending heartbeats
2. **Edge Function** (`supabase/functions/health-monitor/index.ts`) - Deno-based health checker
3. **Database Layer** (`supabase/migrations/`) - PostgreSQL with partitioning and triggers
4. **Integration Flow** - Complete SDK → Supabase → Edge Function → Alerts workflow

## Multi-Agent Testing Strategy

### Agent Specializations

#### AGENT 1: SDK Test Engineer ✅
**Location**: `tests/supabase/sdk/`
**Responsibilities**:
- Complete Node.js Heartbeat SDK testing
- System metrics collection (CPU, memory, PM2)
- Health endpoint checking with various scenarios  
- Supabase client communication and error handling
- Configuration validation and lifecycle management

**Test Files**:
- `heartbeat-sdk.test.ts` - Comprehensive SDK unit tests
- `heartbeat-sdk-integration.test.ts` - Real-world integration scenarios

#### AGENT 2: Edge Function Specialist ✅
**Location**: `tests/supabase/edge-function/`
**Responsibilities**:
- Deno-based Edge Function testing
- Cron-triggered health checking logic
- Incident creation and auto-resolution workflows
- Slack webhook integration and notification formatting
- Timeout detection and service recovery logic

**Test Files**:
- `health-monitor.test.ts` - Jest-compatible Edge Function tests
- `health-monitor.deno.test.ts` - Native Deno test suite

#### AGENT 3: Integration Architect ✅  
**Location**: `tests/supabase/integration/`
**Responsibilities**:
- End-to-end workflow validation (SDK → DB → Edge Function → Alerts)
- Multi-service coordination testing
- Data consistency between environments
- Failure recovery and resilience testing
- Performance benchmarks for complete workflows

**Test Files**:
- `end-to-end-workflows.test.ts` - Complete integration scenarios

#### AGENT 4: Database Validator ✅
**Location**: `tests/supabase/database/`
**Responsibilities**:
- PostgreSQL functions, triggers, and stored procedures
- Partition management and cleanup validation  
- Row Level Security (RLS) policy testing
- Database performance under load
- Data integrity and constraint validation

**Test Files**:
- `postgresql-functions.test.ts` - Database layer validation

#### AGENT 5: Mock Infrastructure Builder ✅
**Location**: `tests/supabase/utils/`
**Responsibilities**:
- Universal Supabase client mocks (Node.js + Deno compatible)
- System-level mocks (os, PM2, process management)
- HTTP client mocks with configurable responses
- Time manipulation utilities for cron testing
- Realistic data generators and test fixtures

**Utility Files**:
- `supabase-mocks.ts` - Supabase client simulation
- `system-mocks.ts` - OS and PM2 mocks
- `http-mocks.ts` - Network request mocking
- `time-mocks.ts` - Time control utilities
- `test-fixtures.ts` - Data generators and fixtures
- `index.ts` - Centralized exports and setup

## Running Tests

### All Tests
```bash
# Run complete Supabase test suite
npm run test:supabase

# Run with coverage
npm run test:supabase -- --coverage

# Run in watch mode
npm run test:supabase -- --watch
```

### Agent-Specific Tests
```bash
# Agent 1: SDK Tests
npm run test:supabase -- --testPathPattern=sdk

# Agent 2: Edge Function Tests  
npm run test:supabase -- --testPathPattern=edge-function

# Agent 3: Integration Tests
npm run test:supabase -- --testPathPattern=integration

# Agent 4: Database Tests
npm run test:supabase -- --testPathPattern=database
```

### Deno Tests (Agent 2)
```bash
# Run native Deno tests for Edge Function
cd tests/supabase/edge-function
deno test --allow-net --allow-env health-monitor.deno.test.ts
```

## Test Configuration

### Jest Configuration
- **Config File**: `jest.config.js`
- **Setup**: `setup.ts`
- **Coverage**: 90%+ target across all components
- **Parallel Execution**: 50% CPU utilization
- **Project Categorization**: Separate projects for each agent

### Custom Matchers
```typescript
expect(timestamp).toBeValidTimestamp();
expect(serviceId).toBeValidServiceId();
expect(status).toBeValidHealthStatus();
expect(heartbeat).toHaveValidHeartbeatStructure();
```

### Global Test Utilities
```typescript
// Available in all tests
testUtils.waitFor(condition, timeout);
testUtils.mockTime(time);
testUtils.restoreTime();
testUtils.randomServiceId();
testUtils.randomPort();
testUtils.isValidUUID(str);
```

## Mock Infrastructure

### Supabase Client Mock
```typescript
import { mockSupabase } from '../utils';

// Setup test data
mockSupabase.setMockData('services', [mockServices.frontend]);
mockSupabase.setMockError('heartbeats', new Error('Connection failed'));

// Query simulation
const result = await mockSupabase.from('services').select('*').eq('is_active', true);
```

### System Mocks
```typescript
import { setupSystemMocks, pm2MockManager } from '../utils';

// Configure PM2 process state
pm2MockManager.setProcessStatus('mech-frontend', 'online');
pm2MockManager.setProcessMetrics('mech-frontend', 15, 52428800);
```

### HTTP Mocks
```typescript
import { httpMockManager, fetchMockManager } from '../utils';

// Configure responses
httpMockManager.setMockResponse('/health', { statusCode: 200, data: '{"status":"healthy"}' });
fetchMockManager.setMockResponse('https://hooks.slack.com/webhook', { statusCode: 200, data: 'ok' });
```

### Time Control
```typescript
import { setupTimeMocks } from '../utils';

const timeControl = setupTimeMocks();
timeControl.time.advanceTime(60000); // Advance 1 minute
timeControl.cron.triggerJob('health-monitor'); // Trigger cron execution
```

## Data Generators

### Services
```typescript
import { testDataGenerator, mockServices } from '../utils';

// Generate multiple services
const services = testDataGenerator.generateServices(5);

// Use predefined services
const frontend = mockServices.frontend;
const api = mockServices.api;
```

### Heartbeats  
```typescript
import { mockHeartbeats } from '../utils';

const healthyHeartbeat = mockHeartbeats.healthy('service-id', timestamp);
const unhealthyHeartbeat = mockHeartbeats.unhealthy('service-id', timestamp);
const timeoutHeartbeat = mockHeartbeats.timeout('service-id', timestamp);
```

### Load Testing Data
```typescript
// Generate large datasets for performance testing
const { services, heartbeats } = testDataGenerator.generateLoadTestData(50, 100);
```

## Test Categories

### Unit Tests
- Individual component functionality
- Mock all external dependencies
- Fast execution (< 100ms per test)
- High code coverage

### Integration Tests  
- Cross-component workflows
- Real-like data flows
- End-to-end scenarios
- Error handling and recovery

### Performance Tests
- Load testing with high volumes
- Memory leak detection
- Response time benchmarks
- Scalability validation

### Database Tests
- Schema validation
- Function testing
- Performance under load
- Data integrity checks

## Quality Standards

### Coverage Targets
- **Lines**: 90%+
- **Functions**: 90%+  
- **Branches**: 85%+
- **Statements**: 90%+

### Performance Benchmarks
- **Heartbeat Processing**: < 100ms per heartbeat
- **Edge Function Execution**: < 30s total
- **Database Queries**: < 50ms for recent data
- **Slack Notifications**: < 5s end-to-end

### Error Handling
- Network failures and timeouts
- Invalid data formats
- Authentication errors
- Resource exhaustion

## Debugging and Troubleshooting

### Test Failures
1. **Check Mock Configuration**: Verify mocks are set up correctly
2. **Environment Variables**: Ensure test environment is configured  
3. **Timing Issues**: Use time control utilities for deterministic tests
4. **Data Consistency**: Verify mock data matches expected formats

### Performance Issues
1. **Memory Leaks**: Check cleanup in afterEach hooks
2. **Slow Tests**: Profile with `--detectSlowTests`
3. **Resource Usage**: Monitor with `--logHeapUsage`

### Common Patterns
```typescript
describe('Test Suite', () => {
  let mocks: ReturnType<typeof setupAllMocks>;
  
  beforeEach(() => {
    mocks = setupAllMocks();
  });
  
  afterEach(() => {
    cleanupAllMocks();
  });
  
  it('should test functionality', async () => {
    // Test implementation
  });
});
```

## CI/CD Integration

### GitHub Actions Workflow
```yaml
- name: Run Supabase Tests
  run: |
    npm run test:supabase -- --ci --coverage --watchAll=false
    
- name: Run Deno Tests  
  run: |
    deno test --allow-net --allow-env tests/supabase/edge-function/
```

### Quality Gates
- All tests must pass
- Coverage thresholds must be met
- No security vulnerabilities
- Performance benchmarks satisfied

## Contributing

### Adding New Tests
1. Identify the appropriate agent specialization
2. Use existing mock infrastructure
3. Follow established patterns and conventions
4. Include both success and failure scenarios
5. Add performance considerations
6. Update documentation

### Mock Extensions
1. Add new mocks to appropriate utility files
2. Maintain compatibility across Node.js and Deno
3. Include realistic data and edge cases
4. Document mock capabilities and limitations

### Performance Testing
1. Use consistent data sizes and scenarios
2. Establish baseline measurements
3. Test under various load conditions
4. Monitor resource usage and cleanup

---

This multi-agent testing approach ensures comprehensive coverage of the Supabase monitoring service while maintaining clear separation of concerns and enabling parallel development and testing workflows.
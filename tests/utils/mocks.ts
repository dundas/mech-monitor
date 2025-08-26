import { ServiceConfig, HealthCheck, Heartbeat, HeartbeatTracking, Incident } from '../../src/types';

// Mock KV Namespace for Cloudflare Workers
export class MockKVNamespace {
  private store = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.store.get(key) || null;
  }

  async put(key: string, value: string, options?: any): Promise<void> {
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  // Helper to check stored values in tests
  getAll(): Map<string, string> {
    return new Map(this.store);
  }
}

// Mock Environment for Cloudflare Workers
export const createMockEnv = (overrides: any = {}) => ({
  HEARTBEAT_CACHE: new MockKVNamespace(),
  STATUS_CACHE: new MockKVNamespace(),
  TOKEN_STORE: new MockKVNamespace(),
  MONGODB_DATA_API_KEY: 'test-api-key',
  MONGODB_APP_ID: 'test-app-id',
  MONGODB_CLUSTER: 'test-cluster',
  MONGODB_DATABASE: 'mech-monitor-test',
  NOTIFICATION_WEBHOOK: 'https://hooks.slack.com/test-webhook',
  ENVIRONMENT: 'test',
  ...overrides,
});

// MongoDB API Response Mocks
export const createMockMongoResponse = (data: any) => ({
  ok: true,
  json: async () => data,
  text: async () => JSON.stringify(data),
  status: 200,
  statusText: 'OK',
});

export const createMockMongoErrorResponse = (status: number = 500, message: string = 'Internal Server Error') => ({
  ok: false,
  json: async () => ({ error: message }),
  text: async () => message,
  status,
  statusText: message,
});

// Mock data generators
export const createMockServiceConfig = (overrides: Partial<ServiceConfig> = {}): ServiceConfig => ({
  serviceId: 'test-service',
  serviceName: 'Test Service',
  healthEndpoint: 'https://test-service.com/health',
  checkInterval: 60,
  checkTimeout: 5000,
  heartbeatEnabled: true,
  expectedHeartbeatInterval: 30,
  heartbeatTimeout: 90,
  heartbeatToken: 'test-token',
  monitoringMode: 'hybrid',
  retryCount: 2,
  isActive: true,
  alertThresholds: {
    responseTime: 2000,
    errorRate: 5,
    heartbeatMissCount: 3,
  },
  notifications: {
    slackChannel: '#test-alerts',
  },
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  ...overrides,
});

export const createMockHealthCheck = (overrides: Partial<HealthCheck> = {}): HealthCheck => ({
  serviceId: 'test-service',
  checkType: 'active',
  status: 'healthy',
  responseTime: 150,
  statusCode: 200,
  timestamp: new Date(),
  ...overrides,
});

export const createMockHeartbeat = (overrides: Partial<Heartbeat> = {}): Heartbeat => ({
  serviceId: 'test-service',
  status: 'healthy',
  timestamp: new Date(),
  receivedAt: new Date(),
  latency: 50,
  metrics: {
    cpu: 25,
    memory: {
      used: 1024,
      total: 4096,
      percentage: 25,
    },
    uptime: 3600,
    requestsPerSecond: 10,
    averageResponseTime: 100,
    errorRate: 0.5,
  },
  version: '1.0.0',
  hostname: 'test-host',
  ...overrides,
});

export const createMockHeartbeatTracking = (overrides: Partial<HeartbeatTracking> = {}): HeartbeatTracking => ({
  serviceId: 'test-service',
  lastHeartbeat: new Date(),
  lastHealthCheck: new Date(),
  missedHeartbeats: 0,
  totalHeartbeats: 100,
  totalMissed: 5,
  status: 'active',
  statusChangedAt: new Date(),
  averageLatency: 75,
  uptimePercentage: 95,
  metadata: {
    lastKnownVersion: '1.0.0',
    lastKnownHost: 'test-host',
    recentErrors: [],
  },
  ...overrides,
});

export const createMockIncident = (overrides: Partial<Incident> = {}): Incident => ({
  serviceId: 'test-service',
  incidentType: 'health_check_failure',
  status: 'open',
  severity: 'major',
  detectedAt: new Date(),
  detectedBy: 'active_check',
  errorDetails: {
    message: 'Health check failed',
    statusCode: 500,
    failedChecks: 1,
  },
  ...overrides,
});

// Mock HTTP responses
export const createMockFetchResponse = (data: any, options: any = {}) => ({
  ok: options.ok !== undefined ? options.ok : true,
  status: options.status || 200,
  statusText: options.statusText || 'OK',
  headers: new Map(Object.entries(options.headers || {})),
  json: async () => data,
  text: async () => typeof data === 'string' ? data : JSON.stringify(data),
  ...options,
});

// MongoDB request matchers for Jest
export const expectMongoRequest = (collection: string, action: string) => {
  return expect.objectContaining({
    collection,
    database: 'mech-monitor-test',
    dataSource: 'test-cluster',
  });
};

// Helper to mock successful MongoDB operations
export const mockMongoSuccess = (documents: any[] = []) => {
  (global.fetch as jest.Mock).mockResolvedValueOnce(
    createMockFetchResponse({
      documents,
      document: documents[0] || null,
      insertedId: documents[0]?._id || 'test-id',
      matchedCount: documents.length,
      modifiedCount: documents.length,
    })
  );
};

// Helper to mock MongoDB errors
export const mockMongoError = (status: number = 500, message: string = 'MongoDB Error') => {
  (global.fetch as jest.Mock).mockResolvedValueOnce(
    createMockFetchResponse({ error: message }, { ok: false, status })
  );
};

// Helper to mock service health endpoint responses
export const mockServiceHealthResponse = (status: number = 200, data: any = { status: 'healthy' }) => {
  (global.fetch as jest.Mock).mockResolvedValueOnce(
    createMockFetchResponse(data, { status })
  );
};

// Helper to mock Slack webhook responses
export const mockSlackWebhookResponse = (success: boolean = true) => {
  const response = success 
    ? createMockFetchResponse('ok')
    : createMockFetchResponse({ error: 'Invalid webhook' }, { ok: false, status: 400 });
  
  (global.fetch as jest.Mock).mockResolvedValueOnce(response);
};

// Enhanced mocks for monitor.js legacy code testing
export class MockMongooseConnection {
  private _readyState: number = 1; // 1 = connected
  private _events: Map<string, Function[]> = new Map();

  get readyState() {
    return this._readyState;
  }

  setReadyState(state: number) {
    this._readyState = state;
  }

  on(event: string, handler: Function) {
    if (!this._events.has(event)) {
      this._events.set(event, []);
    }
    this._events.get(event)!.push(handler);
  }

  emit(event: string, ...args: any[]) {
    const handlers = this._events.get(event) || [];
    handlers.forEach(handler => handler(...args));
  }

  close() {
    this._readyState = 0;
    return Promise.resolve();
  }
}

// Mock PM2 ecosystem for process management tests
export const createMockPM2 = () => ({
  start: jest.fn().mockImplementation((ecosystem, callback) => {
    callback(null, [{ pm_id: 0, name: 'mech-monitor', status: 'online' }]);
  }),
  stop: jest.fn().mockImplementation((name, callback) => {
    callback(null, [{ pm_id: 0, name: 'mech-monitor', status: 'stopped' }]);
  }),
  restart: jest.fn().mockImplementation((name, callback) => {
    callback(null, [{ pm_id: 0, name: 'mech-monitor', status: 'online' }]);
  }),
  list: jest.fn().mockImplementation((callback) => {
    callback(null, [{ pm_id: 0, name: 'mech-monitor', status: 'online', cpu: 25, memory: 128000 }]);
  }),
  connect: jest.fn().mockImplementation((callback) => callback(null)),
  disconnect: jest.fn().mockImplementation(() => {}),
});

// Mock Node-cron for scheduled task testing
export const createMockCron = () => ({
  schedule: jest.fn().mockImplementation((pattern, callback) => {
    // Immediately execute for testing
    if (process.env.NODE_ENV === 'test') {
      setTimeout(callback, 10);
    }
    return {
      destroy: jest.fn(),
      start: jest.fn(),
      stop: jest.fn(),
    };
  }),
  getTasks: jest.fn().mockReturnValue(new Map()),
});

// Mock Express server for integration testing
export const createMockExpressServer = () => ({
  listen: jest.fn().mockImplementation((port, callback) => {
    callback && callback();
    return {
      close: jest.fn().mockImplementation((callback) => {
        callback && callback();
      }),
      address: () => ({ port }),
    };
  }),
  close: jest.fn().mockImplementation((callback) => {
    callback && callback();
  }),
});

// Mock process for graceful shutdown testing
export const createMockProcess = () => ({
  uptime: jest.fn().mockReturnValue(3600),
  exit: jest.fn(),
  on: jest.fn(),
  removeListener: jest.fn(),
  kill: jest.fn(),
  env: { ...process.env, NODE_ENV: 'test' },
});

// Performance test data generators
export const createLoadTestScenarios = () => ({
  lightLoad: {
    concurrent: 10,
    duration: 1000, // 1 second
    services: 5,
  },
  mediumLoad: {
    concurrent: 50,
    duration: 5000, // 5 seconds
    services: 15,
  },
  heavyLoad: {
    concurrent: 100,
    duration: 10000, // 10 seconds
    services: 30,
  },
});

// Memory usage tracking for leak detection
export class MockMemoryMonitor {
  private samples: number[] = [];
  
  sample() {
    const usage = process.memoryUsage();
    this.samples.push(usage.heapUsed);
    return usage;
  }
  
  getGrowthRate() {
    if (this.samples.length < 2) return 0;
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    return (last - first) / this.samples.length;
  }
  
  reset() {
    this.samples = [];
  }
}
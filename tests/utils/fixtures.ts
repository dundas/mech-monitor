import { HeartbeatRequest, ReportedIssue } from '../../src/types';

// Test data fixtures for consistent test data

export const TEST_SERVICES = [
  {
    serviceId: 'mech-queue',
    serviceName: 'Queue Service',
    healthEndpoint: 'https://queue.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'queue-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2,
    },
    notifications: {
      slackChannel: '#mech-queue-alerts',
    },
  },
  {
    serviceId: 'mech-llm',
    serviceName: 'LLM Service', 
    healthEndpoint: 'https://llm.mech.is/health',
    checkInterval: 300,
    checkTimeout: 10000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 120,
    heartbeatTimeout: 300,
    heartbeatToken: 'llm-service-token',
    monitoringMode: 'passive',
    retryCount: 1,
    isActive: true,
    alertThresholds: {
      responseTime: 5000,
      errorRate: 10,
      heartbeatMissCount: 3,
    },
    notifications: {
      slackChannel: '#mech-llm-alerts',
      emails: ['llm-team@mech.ai'],
    },
  },
  {
    serviceId: 'mech-indexer',
    serviceName: 'Indexer Service',
    healthEndpoint: 'https://indexer.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: false,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'indexer-service-token',
    monitoringMode: 'active',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2,
    },
  },
];

export const SAMPLE_HEALTH_RESPONSES = {
  healthy: {
    status: 'healthy',
    uptime: 3600,
    version: '1.2.3',
    metrics: {
      cpu: 15,
      memory: 45,
      activeConnections: 12,
    },
  },
  degraded: {
    status: 'degraded',
    uptime: 3600,
    version: '1.2.3',
    warnings: ['High memory usage'],
    metrics: {
      cpu: 75,
      memory: 85,
      activeConnections: 50,
    },
  },
  unhealthy: {
    status: 'unhealthy',
    error: 'Database connection failed',
    uptime: 3600,
    version: '1.2.3',
  },
  minimal: {
    status: 'ok',
  },
  withError: {
    errors: ['Critical error occurred'],
    healthy: false,
  },
};

export const createValidHeartbeatRequest = (overrides: Partial<HeartbeatRequest> = {}): HeartbeatRequest => ({
  serviceId: 'mech-queue',
  token: 'queue-service-token',
  status: 'healthy',
  timestamp: new Date().toISOString(),
  metrics: {
    cpu: 25,
    memory: {
      used: 1073741824, // 1GB
      total: 4294967296, // 4GB
      percentage: 25,
    },
    uptime: 7200, // 2 hours
    requestsPerSecond: 15,
    averageResponseTime: 120,
    errorRate: 0.1,
    queueDepth: 5,
    activeJobs: 3,
  },
  version: '1.0.0',
  hostname: 'queue-worker-01',
  metadata: {
    region: 'us-east-1',
    instance: 'i-1234567890abcdef0',
  },
  ...overrides,
});

export const createReportedIssue = (overrides: Partial<ReportedIssue> = {}): ReportedIssue => ({
  source: 'user',
  reporterId: 'user-123',
  serviceId: 'mech-queue',
  title: 'Service experiencing slow response times',
  description: 'Users are reporting slow response times when submitting jobs to the queue service.',
  severity: 'major',
  category: 'performance',
  status: 'new',
  createdAt: new Date(),
  updatedAt: new Date(),
  metadata: {
    userAgent: 'Mozilla/5.0',
    sessionId: 'sess_123',
  },
  ...overrides,
});

// Common test scenarios
export const SCENARIOS = {
  healthyService: {
    healthCheck: {
      serviceId: 'mech-queue',
      checkType: 'active' as const,
      status: 'healthy' as const,
      responseTime: 150,
      statusCode: 200,
      timestamp: new Date(),
    },
    heartbeat: {
      serviceId: 'mech-queue',
      status: 'healthy' as const,
      timestamp: new Date(),
      receivedAt: new Date(),
      latency: 25,
      metrics: {
        cpu: 20,
        memory: { used: 1024, total: 4096, percentage: 25 },
        uptime: 3600,
      },
    },
    tracking: {
      serviceId: 'mech-queue',
      lastHeartbeat: new Date(),
      lastHealthCheck: new Date(),
      missedHeartbeats: 0,
      totalHeartbeats: 100,
      totalMissed: 2,
      status: 'active' as const,
      statusChangedAt: new Date(),
      averageLatency: 30,
      uptimePercentage: 98,
      metadata: {
        lastKnownVersion: '1.0.0',
        lastKnownHost: 'test-host',
        recentErrors: [],
      },
    },
  },

  unhealthyService: {
    healthCheck: {
      serviceId: 'mech-llm',
      checkType: 'active' as const,
      status: 'unhealthy' as const,
      responseTime: 5000,
      statusCode: 500,
      errorMessage: 'Internal Server Error',
      timestamp: new Date(),
    },
    incident: {
      serviceId: 'mech-llm',
      incidentType: 'health_check_failure' as const,
      status: 'open' as const,
      severity: 'critical' as const,
      detectedAt: new Date(),
      detectedBy: 'active_check' as const,
      errorDetails: {
        message: 'Health check failed with HTTP 500',
        statusCode: 500,
        failedChecks: 3,
      },
    },
  },

  missingHeartbeat: {
    tracking: {
      serviceId: 'mech-storage',
      lastHeartbeat: new Date(Date.now() - 300000), // 5 minutes ago
      lastHealthCheck: new Date(),
      missedHeartbeats: 5,
      totalHeartbeats: 200,
      totalMissed: 10,
      status: 'missing' as const,
      statusChangedAt: new Date(Date.now() - 60000), // 1 minute ago
      averageLatency: 45,
      uptimePercentage: 95,
      metadata: {
        lastKnownVersion: '1.1.0',
        lastKnownHost: 'storage-01',
        recentErrors: ['Connection timeout'],
      },
    },
  },
};

// Time-based test helpers
export const createDateOffset = (offsetSeconds: number): Date => {
  return new Date(Date.now() + offsetSeconds * 1000);
};

// Metric threshold violations
export const THRESHOLD_VIOLATIONS = {
  highCpu: {
    ...createValidHeartbeatRequest(),
    metrics: {
      ...createValidHeartbeatRequest().metrics,
      cpu: 95, // Above typical 90% threshold
    },
  },
  highMemory: {
    ...createValidHeartbeatRequest(),
    metrics: {
      ...createValidHeartbeatRequest().metrics,
      memory: {
        used: 3865470976, // ~3.6GB
        total: 4294967296, // 4GB
        percentage: 95, // Above 90% threshold
      },
    },
  },
  highErrorRate: {
    ...createValidHeartbeatRequest(),
    metrics: {
      ...createValidHeartbeatRequest().metrics,
      errorRate: 15, // Above 5% threshold for most services
    },
  },
  slowResponse: {
    ...createValidHeartbeatRequest(),
    metrics: {
      ...createValidHeartbeatRequest().metrics,
      averageResponseTime: 3000, // Above 2000ms threshold
    },
  },
};

// PM2 ecosystem configuration for testing
export const TEST_PM2_ECOSYSTEM = {
  apps: [{
    name: 'mech-monitor',
    script: './src/monitor.js',
    instances: 2,
    exec_mode: 'cluster',
    env: {
      NODE_ENV: 'test',
      PORT: 3001,
      MONGODB_URI: 'mongodb://localhost:27017/mech-monitor-test',
    },
    error_file: './logs/pm2-error.log',
    out_file: './logs/pm2-out.log',
    log_file: './logs/pm2-combined.log',
    time: true,
  }],
};

// Extended performance test scenarios
export const PERFORMANCE_SCENARIOS = {
  baselineMetrics: {
    healthCheckDuration: 150, // ms
    heartbeatProcessing: 50, // ms
    dbOperationTime: 25, // ms
    memoryUsage: 128, // MB
  },
  stressTestMetrics: {
    concurrentRequests: 100,
    monitoringCycleFrequency: 5000, // 5 seconds instead of 60
    serviceCount: 50,
    expectedMaxLatency: 5000, // ms
  },
  resourceLimits: {
    maxMemoryGrowth: 10, // MB per hour
    maxCpuUsage: 80, // percentage
    maxDatabaseConnections: 100,
    maxResponseTime: 10000, // ms
  },
};

// API endpoint test scenarios
export const API_SCENARIOS = {
  healthEndpoint: {
    path: '/health',
    method: 'GET',
    expectedStatus: 200,
    expectedFields: ['status', 'uptime', 'mongodb', 'services'],
  },
  statusEndpoint: {
    path: '/status',
    method: 'GET',
    expectedStatus: 200,
    expectedFields: ['monitorStatus', 'services', 'activeIncidents'],
  },
  heartbeatEndpoint: {
    path: '/heartbeat',
    method: 'POST',
    requiresAuth: true,
    payload: createValidHeartbeatRequest(),
    expectedStatus: 200,
  },
};
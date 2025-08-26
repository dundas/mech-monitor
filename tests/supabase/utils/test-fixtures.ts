/**
 * AGENT 5: Mock Infrastructure Builder
 * Test fixtures and data generators for Supabase monitoring service testing
 */

// Service configuration fixtures
export const mockServices = {
  frontend: {
    id: 'frontend-service-uuid',
    service_id: 'mech-frontend',
    service_name: 'Frontend Service',
    description: 'Next.js frontend application',
    health_endpoint: 'http://localhost:3000/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false },
    metadata: { 
      environment: 'production',
      version: '2.1.0',
      team: 'frontend'
    },
    created_at: '2024-01-15T10:00:00.000Z',
    updated_at: '2024-01-15T10:00:00.000Z'
  },
  
  api: {
    id: 'api-service-uuid',
    service_id: 'mech-api',
    service_name: 'API Service',
    description: 'Express.js API server',
    health_endpoint: 'http://localhost:8000/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 180,
    is_active: true,
    alert_channels: { slack: true, email: true },
    metadata: {
      environment: 'production',
      version: '1.5.2',
      team: 'backend'
    },
    created_at: '2024-01-15T09:30:00.000Z',
    updated_at: '2024-01-20T14:15:00.000Z'
  },

  worker: {
    id: 'worker-service-uuid',
    service_id: 'mech-worker',
    service_name: 'Background Worker',
    description: 'Task processing service',
    health_endpoint: 'http://localhost:9000/health',
    expected_interval_seconds: 120,
    timeout_threshold_seconds: 600,
    is_active: true,
    alert_channels: { slack: true, email: false },
    metadata: {
      environment: 'production',
      version: '1.2.1',
      team: 'backend',
      queue_type: 'redis'
    },
    created_at: '2024-01-10T16:20:00.000Z',
    updated_at: '2024-01-25T11:30:00.000Z'
  },

  inactive: {
    id: 'inactive-service-uuid',
    service_id: 'old-service',
    service_name: 'Deprecated Service',
    description: 'Legacy service being phased out',
    health_endpoint: 'http://localhost:7000/health',
    expected_interval_seconds: 300,
    timeout_threshold_seconds: 900,
    is_active: false,
    alert_channels: { slack: false, email: false },
    metadata: {
      environment: 'production',
      version: '0.9.0',
      team: 'legacy',
      deprecated: true
    },
    created_at: '2023-06-15T08:00:00.000Z',
    updated_at: '2024-01-01T00:00:00.000Z'
  }
};

// Heartbeat fixtures
export const mockHeartbeats = {
  healthy: (serviceId: string = 'mech-frontend', timestamp?: string) => ({
    id: `heartbeat-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    service_id: serviceId,
    service_name: mockServices.frontend.service_name,
    timestamp: timestamp || new Date().toISOString(),
    status: 'healthy',
    health_check: {
      status: 'healthy',
      statusCode: 200,
      responseTime: 45,
      data: {
        status: 'ok',
        uptime: 3600,
        memory: { used: '150MB', free: '350MB' },
        database: 'connected',
        redis: 'connected'
      }
    },
    metrics: {
      cpu: {
        usage: 15,
        cores: 4,
        loadAverage: { '1m': 0.5, '5m': 0.8, '15m': 1.2 }
      },
      memory: {
        total: 8589934592,
        used: 4294967296,
        free: 4294967296,
        percentage: 50
      },
      uptime: 86400,
      processUptime: 3600,
      pm2: {
        id: 0,
        name: 'mech-frontend',
        status: 'online',
        restarts: 0,
        cpu: 15,
        memory: 52428800,
        instances: 1
      }
    },
    metadata: {
      hostname: 'prod-web-01',
      platform: 'linux',
      arch: 'x64',
      node_version: 'v18.17.0',
      environment: 'production'
    },
    created_at: timestamp || new Date().toISOString()
  }),

  unhealthy: (serviceId: string = 'mech-api', timestamp?: string) => ({
    id: `heartbeat-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    service_id: serviceId,
    service_name: mockServices.api.service_name,
    timestamp: timestamp || new Date().toISOString(),
    status: 'unhealthy',
    health_check: {
      status: 'error',
      statusCode: 500,
      responseTime: 5000,
      error: 'Database connection failed'
    },
    metrics: {
      cpu: {
        usage: 85,
        cores: 4,
        loadAverage: { '1m': 3.2, '5m': 2.8, '15m': 2.1 }
      },
      memory: {
        total: 8589934592,
        used: 7516192768,
        free: 1073741824,
        percentage: 87
      },
      uptime: 86400,
      processUptime: 3600,
      pm2: {
        id: 1,
        name: 'mech-api',
        status: 'errored',
        restarts: 5,
        cpu: 85,
        memory: 104857600,
        instances: 4
      }
    },
    metadata: {
      hostname: 'prod-api-02',
      platform: 'linux',
      arch: 'x64',
      node_version: 'v18.17.0',
      environment: 'production',
      error_details: 'Connection timeout to PostgreSQL'
    },
    created_at: timestamp || new Date().toISOString()
  }),

  timeout: (serviceId: string = 'mech-worker', timestamp?: string) => ({
    id: `heartbeat-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    service_id: serviceId,
    service_name: mockServices.worker.service_name,
    timestamp: timestamp || new Date().toISOString(),
    status: 'timeout',
    health_check: {
      status: 'timeout',
      responseTime: 10000,
      error: 'Health check timeout after 10s'
    },
    metrics: {
      cpu: {
        usage: 95,
        cores: 2,
        loadAverage: { '1m': 8.5, '5m': 7.2, '15m': 6.1 }
      },
      memory: {
        total: 4294967296,
        used: 4026531840,
        free: 268435456,
        percentage: 93
      },
      uptime: 172800, // 2 days
      processUptime: 1800   // 30 minutes (recently restarted)
    },
    metadata: {
      hostname: 'prod-worker-01',
      platform: 'linux',
      arch: 'x64',
      node_version: 'v18.17.0',
      environment: 'production'
    },
    created_at: timestamp || new Date().toISOString()
  })
};

// Incident fixtures
export const mockIncidents = {
  open: {
    id: 'incident-open-uuid',
    service_id: 'mech-api',
    incident_type: 'health_check_failure',
    status: 'open',
    severity: 'high',
    detected_at: new Date(Date.now() - 300000).toISOString(), // 5 minutes ago
    acknowledged_at: null,
    resolved_at: null,
    error_details: {
      status: 'unhealthy',
      statusCode: 500,
      error: 'Database connection failed',
      responseTime: 5000
    },
    resolution_notes: null,
    alert_sent: true,
    created_at: new Date(Date.now() - 300000).toISOString(),
    updated_at: new Date(Date.now() - 300000).toISOString()
  },

  acknowledged: {
    id: 'incident-ack-uuid',
    service_id: 'mech-worker',
    incident_type: 'high_response_time',
    status: 'acknowledged',
    severity: 'medium',
    detected_at: new Date(Date.now() - 900000).toISOString(), // 15 minutes ago
    acknowledged_at: new Date(Date.now() - 600000).toISOString(), // 10 minutes ago
    resolved_at: null,
    error_details: {
      status: 'degraded',
      responseTime: 8500,
      threshold: 5000
    },
    resolution_notes: 'Investigating high memory usage',
    alert_sent: true,
    created_at: new Date(Date.now() - 900000).toISOString(),
    updated_at: new Date(Date.now() - 600000).toISOString()
  },

  resolved: {
    id: 'incident-resolved-uuid',
    service_id: 'mech-frontend',
    incident_type: 'heartbeat_timeout',
    status: 'resolved',
    severity: 'high',
    detected_at: new Date(Date.now() - 1800000).toISOString(), // 30 minutes ago
    acknowledged_at: new Date(Date.now() - 1500000).toISOString(), // 25 minutes ago
    resolved_at: new Date(Date.now() - 300000).toISOString(), // 5 minutes ago
    error_details: {
      status: 'timeout',
      last_heartbeat: new Date(Date.now() - 2100000).toISOString(),
      time_since: 600
    },
    resolution_notes: 'Service recovered after PM2 restart',
    alert_sent: true,
    created_at: new Date(Date.now() - 1800000).toISOString(),
    updated_at: new Date(Date.now() - 300000).toISOString()
  }
};

// Test data generators
export class TestDataGenerator {
  private serviceCounter = 0;
  private heartbeatCounter = 0;
  private incidentCounter = 0;

  // Generate multiple services
  generateServices(count: number, options: Partial<typeof mockServices.frontend> = {}) {
    const services = [];
    for (let i = 0; i < count; i++) {
      const serviceId = `test-service-${++this.serviceCounter}`;
      services.push({
        ...mockServices.frontend,
        id: `${serviceId}-uuid`,
        service_id: serviceId,
        service_name: `Test Service ${this.serviceCounter}`,
        health_endpoint: `http://localhost:${3000 + i}/health`,
        ...options
      });
    }
    return services;
  }

  // Generate heartbeat sequence
  generateHeartbeatSequence(serviceId: string, count: number, intervalMs: number = 60000, startTime?: Date) {
    const heartbeats = [];
    const baseTime = startTime ? startTime.getTime() : Date.now() - (count * intervalMs);
    
    for (let i = 0; i < count; i++) {
      const timestamp = new Date(baseTime + (i * intervalMs)).toISOString();
      const status = Math.random() > 0.1 ? 'healthy' : 'unhealthy'; // 90% healthy
      
      heartbeats.push(
        status === 'healthy' 
          ? mockHeartbeats.healthy(serviceId, timestamp)
          : mockHeartbeats.unhealthy(serviceId, timestamp)
      );
    }
    
    return heartbeats;
  }

  // Generate incident with lifecycle
  generateIncidentLifecycle(serviceId: string, duration: number = 900000) { // 15 minutes default
    const detectedAt = new Date(Date.now() - duration);
    const acknowledgedAt = new Date(detectedAt.getTime() + 300000); // 5 minutes to acknowledge
    const resolvedAt = new Date(acknowledgedAt.getTime() + 600000); // 10 minutes to resolve
    
    return [
      {
        ...mockIncidents.open,
        id: `incident-${++this.incidentCounter}-uuid`,
        service_id: serviceId,
        detected_at: detectedAt.toISOString(),
        created_at: detectedAt.toISOString(),
        updated_at: detectedAt.toISOString()
      },
      {
        ...mockIncidents.acknowledged,
        id: `incident-${this.incidentCounter}-uuid`,
        service_id: serviceId,
        detected_at: detectedAt.toISOString(),
        acknowledged_at: acknowledgedAt.toISOString(),
        created_at: detectedAt.toISOString(),
        updated_at: acknowledgedAt.toISOString()
      },
      {
        ...mockIncidents.resolved,
        id: `incident-${this.incidentCounter}-uuid`,
        service_id: serviceId,
        detected_at: detectedAt.toISOString(),
        acknowledged_at: acknowledgedAt.toISOString(),
        resolved_at: resolvedAt.toISOString(),
        created_at: detectedAt.toISOString(),
        updated_at: resolvedAt.toISOString()
      }
    ];
  }

  // Generate load testing data
  generateLoadTestData(serviceCount: number, heartbeatsPerService: number) {
    const services = this.generateServices(serviceCount, { is_active: true });
    const allHeartbeats = [];
    
    services.forEach(service => {
      const heartbeats = this.generateHeartbeatSequence(
        service.service_id,
        heartbeatsPerService,
        60000, // 1 minute intervals
        new Date(Date.now() - (heartbeatsPerService * 60000))
      );
      allHeartbeats.push(...heartbeats);
    });
    
    return { services, heartbeats: allHeartbeats };
  }

  // Generate failure scenarios
  generateFailureScenarios() {
    return {
      cascadingFailure: {
        services: [
          { ...mockServices.api, service_id: 'database-service' },
          { ...mockServices.frontend, service_id: 'api-service', health_endpoint: 'http://localhost:8000/health' },
          { ...mockServices.worker, service_id: 'frontend-service', health_endpoint: 'http://localhost:3000/health' }
        ],
        incidents: [
          { ...mockIncidents.open, service_id: 'database-service', detected_at: new Date(Date.now() - 600000).toISOString() },
          { ...mockIncidents.open, service_id: 'api-service', detected_at: new Date(Date.now() - 480000).toISOString() },
          { ...mockIncidents.open, service_id: 'frontend-service', detected_at: new Date(Date.now() - 360000).toISOString() }
        ]
      },
      
      intermittentFailure: {
        services: [mockServices.api],
        heartbeats: [
          mockHeartbeats.healthy('mech-api', new Date(Date.now() - 300000).toISOString()),
          mockHeartbeats.unhealthy('mech-api', new Date(Date.now() - 240000).toISOString()),
          mockHeartbeats.healthy('mech-api', new Date(Date.now() - 180000).toISOString()),
          mockHeartbeats.unhealthy('mech-api', new Date(Date.now() - 120000).toISOString()),
          mockHeartbeats.healthy('mech-api', new Date(Date.now() - 60000).toISOString())
        ]
      },
      
      timeoutScenario: {
        services: [mockServices.worker],
        heartbeats: [
          mockHeartbeats.healthy('mech-worker', new Date(Date.now() - 900000).toISOString()), // 15 minutes ago
          mockHeartbeats.timeout('mech-worker', new Date(Date.now() - 300000).toISOString())   // 5 minutes ago
        ],
        incidents: [
          { ...mockIncidents.open, service_id: 'mech-worker', incident_type: 'heartbeat_timeout' }
        ]
      }
    };
  }

  reset() {
    this.serviceCounter = 0;
    this.heartbeatCounter = 0;
    this.incidentCounter = 0;
  }
}

// Slack webhook fixtures
export const mockSlackWebhooks = {
  successResponse: {
    statusCode: 200,
    data: 'ok'
  },
  
  errorResponse: {
    statusCode: 400,
    data: JSON.stringify({ error: 'invalid_webhook_url' })
  },

  sampleAlert: {
    text: '🚨 Alert: API Service',
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: 'API Service - HIGH Alert'
        }
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: '*Service ID:*\nmech-api' },
          { type: 'mrkdwn', text: '*Status:*\nunhealthy' },
          { type: 'mrkdwn', text: '*Incident Type:*\nhealth_check_failure' },
          { type: 'mrkdwn', text: '*Time:*\n2024-01-26 10:30:00' }
        ]
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: '*Details:*\nDatabase connection failed'
        }
      }
    ]
  }
};

// Environment configuration fixtures
export const mockEnvironments = {
  test: {
    SUPABASE_URL: 'https://test-project.supabase.co',
    SUPABASE_ANON_KEY: 'test-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    SLACK_WEBHOOK_URL: 'https://hooks.slack.com/test-webhook',
    NODE_ENV: 'test'
  },
  
  development: {
    SUPABASE_URL: 'https://dev-project.supabase.co',
    SUPABASE_ANON_KEY: 'dev-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'dev-service-role-key',
    SLACK_WEBHOOK_URL: 'https://hooks.slack.com/dev-webhook',
    NODE_ENV: 'development'
  }
};

// Export singleton generator
export const testDataGenerator = new TestDataGenerator();
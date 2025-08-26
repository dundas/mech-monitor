/**
 * AGENT 3: Integration Architect
 * End-to-end integration tests spanning Node.js SDK, Deno Edge Function, and database
 */

import {
  setupAllMocks,
  cleanupAllMocks,
  mockSupabase,
  httpMockManager,
  fetchMockManager,
  timeMockManager,
  setupTimeMocks,
  cleanupTimeMocks,
  testDataGenerator,
  mockServices,
  mockHeartbeats,
  mockIncidents
} from '../utils';

// Mock the SDK for integration testing
const MechHeartbeatSDK = require('../../../heartbeat-sdk/index');

// Mock Edge Function
const createMockEdgeFunction = () => {
  return async (services: any[], slackWebhookUrl?: string) => {
    const results = [];
    
    for (const service of services) {
      // Simulate health check
      const healthResult = await simulateHealthCheck(service);
      results.push(healthResult);
      
      // Handle incidents
      if (healthResult.status === 'unhealthy' || healthResult.status === 'timeout') {
        await createIncident(service, healthResult);
        if (service.alert_channels?.slack && slackWebhookUrl) {
          await sendSlackAlert(service, healthResult, slackWebhookUrl);
        }
      } else if (healthResult.status === 'healthy') {
        await resolveIncidents(service.service_id);
      }
    }
    
    return {
      success: true,
      services_checked: results.length,
      results
    };
  };
};

describe('AGENT 3: End-to-End Integration Tests', () => {
  let mocks: ReturnType<typeof setupAllMocks>;
  let sdk: any;
  let edgeFunction: any;

  beforeEach(() => {
    mocks = setupAllMocks();
    edgeFunction = createMockEdgeFunction();
    
    // Setup environment
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'test-anon-key';
    process.env.SERVICE_ID = 'test-service';
    process.env.SERVICE_NAME = 'Test Service';
    process.env.HEALTH_ENDPOINT = 'http://localhost:3000/health';
    process.env.PM2_HOME = '/home/user/.pm2';
  });

  afterEach(() => {
    if (sdk && typeof sdk.stop === 'function') {
      sdk.stop();
    }
    cleanupAllMocks();
  });

  describe('Complete Monitoring Workflow', () => {
    it('should handle full healthy service workflow: SDK → Database → Edge Function → No Alerts', async () => {
      // Setup service configuration
      mockSupabase.setMockData('services', [mockServices.frontend]);
      
      // Setup healthy responses
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      });
      
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      // Step 1: SDK sends heartbeat
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-frontend',
        serviceName: 'Frontend Service'
      });

      const heartbeatResult = await sdk.sendHeartbeat();
      expect(heartbeatResult.success).toBe(true);
      expect(heartbeatResult.data.status).toBe('healthy');

      // Step 2: Verify heartbeat stored in database
      const heartbeats = mockSupabase.getTableData('heartbeats');
      expect(heartbeats).toHaveLength(1);
      expect(heartbeats[0]).toMatchObject({
        service_id: 'mech-frontend',
        status: 'healthy'
      });

      // Step 3: Edge Function runs health checks
      const services = mockSupabase.getTableData('services');
      const edgeResult = await edgeFunction(services);
      
      expect(edgeResult.success).toBe(true);
      expect(edgeResult.services_checked).toBe(1);
      expect(edgeResult.results[0].status).toBe('healthy');

      // Step 4: Verify no incidents created
      const incidents = mockSupabase.getTableData('incidents');
      expect(incidents).toHaveLength(0);

      // Step 5: Verify no Slack alerts sent
      const slackRequests = httpMockManager.getRequestHistory()
        .filter(req => req.url.includes('slack.com'));
      expect(slackRequests).toHaveLength(0);
    });

    it('should handle full failure workflow: SDK → Database → Edge Function → Incident → Alert', async () => {
      // Setup service with Slack enabled
      const serviceWithAlerts = {
        ...mockServices.frontend,
        alert_channels: { slack: true, email: false }
      };
      mockSupabase.setMockData('services', [serviceWithAlerts]);

      // Setup unhealthy responses
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy', error: 'Database connection failed' })
      });
      
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      fetchMockManager.setMockResponse('https://hooks.slack.com/test-webhook', {
        statusCode: 200,
        data: 'ok'
      });

      // Step 1: SDK detects unhealthy service and sends heartbeat
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-frontend',
        serviceName: 'Frontend Service'
      });

      const heartbeatResult = await sdk.sendHeartbeat();
      expect(heartbeatResult.success).toBe(true);
      expect(heartbeatResult.data.status).toBe('unhealthy');

      // Step 2: Verify unhealthy heartbeat stored
      const heartbeats = mockSupabase.getTableData('heartbeats');
      expect(heartbeats).toHaveLength(1);
      expect(heartbeats[0]).toMatchObject({
        service_id: 'mech-frontend',
        status: 'unhealthy'
      });

      // Step 3: Edge Function processes unhealthy service
      const services = mockSupabase.getTableData('services');
      const edgeResult = await edgeFunction(services, 'https://hooks.slack.com/test-webhook');
      
      expect(edgeResult.success).toBe(true);
      expect(edgeResult.results[0].status).toBe('unhealthy');

      // Step 4: Verify incident created
      const incidents = mockSupabase.getTableData('incidents');
      expect(incidents).toHaveLength(1);
      expect(incidents[0]).toMatchObject({
        service_id: 'mech-frontend',
        incident_type: 'health_check_failure',
        status: 'open',
        severity: 'medium'
      });

      // Step 5: Verify Slack alert sent (mocked)
      expect(fetchMockManager.getRequestHistory()).toContainEqual(
        expect.objectContaining({
          url: 'https://hooks.slack.com/test-webhook'
        })
      );
    });

    it('should handle service recovery workflow: Failure → Recovery → Incident Resolution', async () => {
      const timeControl = setupTimeMocks();
      
      try {
        // Setup service
        mockSupabase.setMockData('services', [mockServices.frontend]);

        // Create SDK
        sdk = new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-anon-key',
          serviceId: 'mech-frontend',
          serviceName: 'Frontend Service'
        });

        httpMockManager.setMockResponse('https://test-project.supabase.co', {
          statusCode: 201,
          data: JSON.stringify({ success: true })
        });

        // Phase 1: Service fails
        httpMockManager.setMockResponse('http://localhost:3000/health', {
          statusCode: 500,
          data: JSON.stringify({ status: 'unhealthy', error: 'Service down' })
        });

        await sdk.sendHeartbeat();
        
        // Edge Function creates incident
        const services = mockSupabase.getTableData('services');
        await edgeFunction(services);

        let incidents = mockSupabase.getTableData('incidents');
        expect(incidents).toHaveLength(1);
        expect(incidents[0].status).toBe('open');

        // Phase 2: Time passes
        timeControl.time.advanceTime(300000); // 5 minutes

        // Phase 3: Service recovers
        httpMockManager.setMockResponse('http://localhost:3000/health', {
          statusCode: 200,
          data: JSON.stringify({ status: 'healthy', uptime: 300 })
        });

        await sdk.sendHeartbeat();
        
        // Edge Function resolves incident
        await edgeFunction(services);

        incidents = mockSupabase.getTableData('incidents');
        expect(incidents).toHaveLength(1);
        expect(incidents[0]).toMatchObject({
          status: 'resolved',
          resolved_at: expect.any(String),
          resolution_notes: expect.stringContaining('auto-resolved')
        });
      } finally {
        cleanupTimeMocks();
      }
    });

    it('should handle heartbeat timeout workflow: Missing Heartbeats → Timeout Detection → High Severity Incident', async () => {
      const timeControl = setupTimeMocks();
      
      try {
        // Setup service with timeout threshold
        const timeoutService = {
          ...mockServices.frontend,
          timeout_threshold_seconds: 300 // 5 minutes
        };
        mockSupabase.setMockData('services', [timeoutService]);

        // Create SDK
        sdk = new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-anon-key',
          serviceId: 'mech-frontend',
          serviceName: 'Frontend Service'
        });

        // Phase 1: Send initial heartbeat
        httpMockManager.setMockResponse('http://localhost:3000/health', {
          statusCode: 200,
          data: JSON.stringify({ status: 'healthy' })
        });
        
        httpMockManager.setMockResponse('https://test-project.supabase.co', {
          statusCode: 201,
          data: JSON.stringify({ success: true })
        });

        await sdk.sendHeartbeat();

        // Phase 2: Time passes beyond timeout threshold
        timeControl.time.advanceTime(400000); // 6 minutes 40 seconds

        // Phase 3: Edge Function detects timeout
        const services = mockSupabase.getTableData('services');
        const edgeResult = await edgeFunction(services);

        expect(edgeResult.results[0]).toMatchObject({
          service_id: 'mech-frontend',
          status: 'timeout',
          time_since_heartbeat: expect.any(Number)
        });

        // Phase 4: High severity incident created
        const incidents = mockSupabase.getTableData('incidents');
        expect(incidents).toHaveLength(1);
        expect(incidents[0]).toMatchObject({
          service_id: 'mech-frontend',
          incident_type: 'heartbeat_timeout',
          status: 'open',
          severity: 'high'
        });
      } finally {
        cleanupTimeMocks();
      }
    });
  });

  describe('Multi-Service Coordination', () => {
    it('should handle multiple services with different states simultaneously', async () => {
      // Setup multiple services
      const services = [
        mockServices.frontend,   // Will be healthy
        mockServices.api,        // Will be unhealthy
        mockServices.worker      // Will timeout
      ];
      mockSupabase.setMockData('services', services);

      // Setup different responses for each service
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });
      
      httpMockManager.setMockResponse('http://localhost:8000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy', error: 'Database error' })
      });
      
      httpMockManager.setMockResponse('http://localhost:9000/health', null); // Timeout

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      // Create SDKs for each service
      const sdks = [
        new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-anon-key',
          serviceId: 'mech-frontend',
          healthEndpoint: 'http://localhost:3000/health'
        }),
        new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-anon-key',
          serviceId: 'mech-api',
          healthEndpoint: 'http://localhost:8000/health'
        }),
        new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-anon-key',
          serviceId: 'mech-worker',
          healthEndpoint: 'http://localhost:9000/health'
        })
      ];

      // Send heartbeats from all services
      const heartbeatResults = await Promise.all(
        sdks.map(sdk => sdk.sendHeartbeat())
      );

      expect(heartbeatResults[0].data.status).toBe('healthy');
      expect(heartbeatResults[1].data.status).toBe('unhealthy');
      expect(heartbeatResults[2].data.status).toBe('timeout');

      // Edge Function processes all services
      const edgeResult = await edgeFunction(services);
      
      expect(edgeResult.services_checked).toBe(3);
      
      const statuses = edgeResult.results.map((r: any) => r.status);
      expect(statuses).toContain('healthy');
      expect(statuses).toContain('unhealthy');
      expect(statuses).toContain('timeout');

      // Verify appropriate incidents created
      const incidents = mockSupabase.getTableData('incidents');
      expect(incidents).toHaveLength(2); // unhealthy + timeout, no incident for healthy

      const incidentTypes = incidents.map((i: any) => i.incident_type);
      expect(incidentTypes).toContain('health_check_failure');
      expect(incidentTypes).toContain('heartbeat_timeout');

      // Cleanup
      sdks.forEach(sdk => sdk.stop());
    });

    it('should handle cascading failure scenarios', async () => {
      const timeControl = setupTimeMocks();
      
      try {
        // Setup services with dependencies (simulated by timing)
        const services = [
          { ...mockServices.api, service_id: 'database' },
          { ...mockServices.frontend, service_id: 'api-server', health_endpoint: 'http://localhost:8000/health' },
          { ...mockServices.worker, service_id: 'frontend', health_endpoint: 'http://localhost:3000/health' }
        ];
        mockSupabase.setMockData('services', services);

        httpMockManager.setMockResponse('https://test-project.supabase.co', {
          statusCode: 201,
          data: JSON.stringify({ success: true })
        });

        // Phase 1: Database fails first
        httpMockManager.setMockResponse('http://localhost:3000/health', {
          statusCode: 500,
          data: JSON.stringify({ status: 'unhealthy', error: 'Database connection failed' })
        });
        
        // Other services still healthy
        httpMockManager.setMockResponse('http://localhost:8000/health', {
          statusCode: 200,
          data: JSON.stringify({ status: 'healthy' })
        });

        let edgeResult = await edgeFunction(services);
        expect(edgeResult.results.filter((r: any) => r.status === 'unhealthy')).toHaveLength(1);

        // Phase 2: API server fails due to database dependency
        timeControl.time.advanceTime(120000); // 2 minutes later
        
        httpMockManager.setMockResponse('http://localhost:8000/health', {
          statusCode: 500,
          data: JSON.stringify({ status: 'unhealthy', error: 'Dependent service unavailable' })
        });

        edgeResult = await edgeFunction(services);
        expect(edgeResult.results.filter((r: any) => r.status === 'unhealthy')).toHaveLength(2);

        // Phase 3: Frontend fails due to API dependency
        timeControl.time.advanceTime(120000); // Another 2 minutes
        
        httpMockManager.setMockResponse('http://localhost:3000/health', {
          statusCode: 500,
          data: JSON.stringify({ status: 'unhealthy', error: 'API server unavailable' })
        });

        edgeResult = await edgeFunction(services);
        expect(edgeResult.results.filter((r: any) => r.status === 'unhealthy')).toHaveLength(3);

        // Verify incidents created for all services
        const incidents = mockSupabase.getTableData('incidents');
        expect(incidents).toHaveLength(3);
        
        // Should have different timestamps showing cascade pattern
        const timestamps = incidents.map((i: any) => new Date(i.detected_at).getTime());
        timestamps.sort();
        
        expect(timestamps[1] - timestamps[0]).toBeGreaterThan(60000); // At least 1 minute apart
        expect(timestamps[2] - timestamps[1]).toBeGreaterThan(60000); // At least 1 minute apart
      } finally {
        cleanupTimeMocks();
      }
    });
  });

  describe('Data Consistency and Flow', () => {
    it('should maintain data consistency between SDK heartbeats and Edge Function processing', async () => {
      // Setup service
      mockSupabase.setMockData('services', [mockServices.frontend]);

      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ 
          status: 'healthy', 
          uptime: 3600,
          metrics: { cpu: 25, memory: '150MB' }
        })
      });
      
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      // SDK sends detailed heartbeat
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-frontend',
        serviceName: 'Frontend Service',
        metadata: { version: '2.1.0', environment: 'production' }
      });

      const heartbeatResult = await sdk.sendHeartbeat();
      
      // Verify detailed data structure
      expect(heartbeatResult.data).toMatchObject({
        service_id: 'mech-frontend',
        service_name: 'Frontend Service',
        status: 'healthy',
        health_check: {
          statusCode: 200,
          responseTime: expect.any(Number),
          data: {
            status: 'healthy',
            uptime: 3600,
            metrics: { cpu: 25, memory: '150MB' }
          }
        },
        metrics: {
          cpu: expect.any(Object),
          memory: expect.any(Object),
          uptime: expect.any(Number)
        },
        metadata: {
          version: '2.1.0',
          environment: 'production',
          hostname: expect.any(String),
          platform: expect.any(String)
        }
      });

      // Edge Function should find this heartbeat
      const services = mockSupabase.getTableData('services');
      const edgeResult = await edgeFunction(services);
      
      expect(edgeResult.results[0]).toMatchObject({
        service_id: 'mech-frontend',
        service_name: 'Frontend Service',
        status: 'healthy',
        based_on: 'heartbeat'
      });

      // Verify no duplicate data or conflicts
      const heartbeats = mockSupabase.getTableData('heartbeats');
      expect(heartbeats).toHaveLength(1);
      expect(heartbeats[0].service_id).toBe('mech-frontend');
    });

    it('should handle data validation and transformation correctly', async () => {
      // Test with various data types and edge cases
      mockSupabase.setMockData('services', [mockServices.frontend]);

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      // SDK with edge case data
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-frontend',
        serviceName: 'Test Service with Special chars: áéíóú & <script>',
        metadata: {
          unicode: 'テスト',
          numbers: 12345,
          boolean: true,
          null_value: null,
          nested: { deep: { value: 'test' } }
        }
      });

      const result = await sdk.sendHeartbeat();
      
      // Verify data is properly serialized and stored
      expect(result.success).toBe(true);
      expect(result.data.service_name).toBe('Test Service with Special chars: áéíóú & <script>');
      expect(result.data.metadata.unicode).toBe('テスト');
      expect(result.data.metadata.numbers).toBe(12345);
      expect(result.data.metadata.boolean).toBe(true);
      expect(result.data.metadata.nested).toEqual({ deep: { value: 'test' } });

      // Verify timestamp format is ISO 8601
      expect(result.data.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

      const heartbeats = mockSupabase.getTableData('heartbeats');
      expect(heartbeats[0].service_name).toBe('Test Service with Special chars: áéíóú & <script>');
    });

    it('should handle network partitions and reconnection gracefully', async () => {
      mockSupabase.setMockData('services', [mockServices.frontend]);

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-frontend',
        serviceName: 'Frontend Service'
      });

      // Phase 1: Network partition - Supabase unavailable
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });
      
      httpMockManager.setMockResponse('https://test-project.supabase.co', 
        new Error('Network timeout')
      );

      const failedResult = await sdk.sendHeartbeat();
      expect(failedResult.success).toBe(false);
      expect(failedResult.error).toContain('Network timeout');

      // Phase 2: Network recovers
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      const recoveredResult = await sdk.sendHeartbeat();
      expect(recoveredResult.success).toBe(true);

      // Verify only successful heartbeat stored
      const heartbeats = mockSupabase.getTableData('heartbeats');
      expect(heartbeats).toHaveLength(1);
      expect(heartbeats[0]).toMatchObject({
        service_id: 'mech-frontend',
        status: 'healthy'
      });
    });
  });

  describe('Performance and Load Testing', () => {
    it('should handle high-frequency heartbeats and Edge Function processing', async () => {
      const services = testDataGenerator.generateServices(5);
      mockSupabase.setMockData('services', services);

      // Setup responses for all services
      services.forEach(service => {
        httpMockManager.setMockResponse(service.health_endpoint, {
          statusCode: 200,
          data: JSON.stringify({ status: 'healthy', uptime: 3600 })
        });
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      // Create SDKs for all services
      const sdks = services.map(service => 
        new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-anon-key',
          serviceId: service.service_id,
          serviceName: service.service_name,
          healthEndpoint: service.health_endpoint
        })
      );

      // Send multiple rounds of heartbeats rapidly
      const startTime = Date.now();
      
      for (let round = 0; round < 3; round++) {
        await Promise.all(sdks.map(sdk => sdk.sendHeartbeat()));
        
        // Edge Function processes after each round
        const edgeResult = await edgeFunction(services);
        expect(edgeResult.success).toBe(true);
        expect(edgeResult.services_checked).toBe(5);
      }
      
      const endTime = Date.now();
      const duration = endTime - startTime;

      // Should complete in reasonable time
      expect(duration).toBeLessThan(5000); // Less than 5 seconds for all operations

      // Verify all heartbeats stored
      const heartbeats = mockSupabase.getTableData('heartbeats');
      expect(heartbeats.length).toBeGreaterThanOrEqual(15); // 3 rounds × 5 services

      // No incidents should be created for healthy services
      const incidents = mockSupabase.getTableData('incidents');
      expect(incidents).toHaveLength(0);

      // Cleanup
      sdks.forEach(sdk => sdk.stop());
    });
  });
});

// Helper functions for integration tests
async function simulateHealthCheck(service: any) {
  if (service.health_endpoint) {
    try {
      const response = await fetch(service.health_endpoint);
      return {
        service_id: service.service_id,
        service_name: service.service_name,
        status: response.ok ? 'healthy' : 'unhealthy',
        status_code: response.status,
        response_time: Math.random() * 100 + 50 // Simulate response time
      };
    } catch (error) {
      return {
        service_id: service.service_id,
        service_name: service.service_name,
        status: 'timeout',
        error: 'Request timeout'
      };
    }
  }
  
  return {
    service_id: service.service_id,
    service_name: service.service_name,
    status: 'unknown'
  };
}

async function createIncident(service: any, healthResult: any) {
  const incidentType = healthResult.status === 'timeout' ? 'heartbeat_timeout' : 'health_check_failure';
  const severity = healthResult.status === 'timeout' ? 'high' : 'medium';
  
  const incident = {
    service_id: service.service_id,
    incident_type: incidentType,
    status: 'open',
    severity: severity,
    error_details: healthResult,
    detected_at: new Date().toISOString()
  };
  
  mockSupabase.addToTable('incidents', incident);
}

async function resolveIncidents(serviceId: string) {
  const incidents = mockSupabase.getTableData('incidents');
  const openIncidents = incidents.filter(i => 
    i.service_id === serviceId && i.status === 'open'
  );
  
  openIncidents.forEach(incident => {
    incident.status = 'resolved';
    incident.resolved_at = new Date().toISOString();
    incident.resolution_notes = 'Service recovered - auto-resolved by health monitor';
  });
}

async function sendSlackAlert(service: any, healthResult: any, webhookUrl: string) {
  const message = {
    text: `Alert: ${service.service_name}`,
    service_id: service.service_id,
    status: healthResult.status
  };
  
  fetchMockManager.setMockResponse(webhookUrl, {
    statusCode: 200,
    data: 'ok'
  });
  
  // Record the alert in the fetch history
  await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message)
  });
}
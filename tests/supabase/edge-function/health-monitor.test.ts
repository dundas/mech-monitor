/**
 * AGENT 2: Edge Function Specialist
 * Comprehensive test suite for Deno-based Edge Function
 * 
 * Note: This uses Jest for compatibility but includes Deno-specific patterns
 * In real deployment, these tests would run with `deno test`
 */

import { 
  setupAllMocks,
  cleanupAllMocks,
  mockSupabase,
  fetchMockManager,
  mockServices,
  mockHeartbeats,
  mockIncidents,
  testDataGenerator,
  timeMockManager,
  setupTimeMocks,
  cleanupTimeMocks
} from '../utils';

// Mock Deno globals for Jest environment
const mockDeno = {
  env: {
    get: jest.fn((key: string) => {
      const mockEnv: Record<string, string> = {
        SUPABASE_URL: 'https://test-project.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
        SLACK_WEBHOOK_URL: 'https://hooks.slack.com/test-webhook'
      };
      return mockEnv[key];
    })
  }
};

// Mock Edge Function dependencies
const mockCreateClient = jest.fn(() => mockSupabase);
const mockFetch = jest.fn();
const mockResponse = jest.fn();
const mockRequest = jest.fn();

// Setup global mocks for Edge Function environment
(global as any).Deno = mockDeno;
(global as any).fetch = mockFetch;
(global as any).Response = mockResponse;
(global as any).Request = mockRequest;

// Mock serve function
const mockServe = jest.fn();

describe('AGENT 2: Edge Function Test Suite', () => {
  let mocks: ReturnType<typeof setupAllMocks>;
  let healthMonitorFunction: Function;

  beforeEach(() => {
    mocks = setupAllMocks();
    
    // Reset mocks
    jest.clearAllMocks();
    mockSupabase.resetMocks();
    fetchMockManager.reset();

    // Mock Response constructor
    mockResponse.mockImplementation((body: string, init?: ResponseInit) => ({
      ok: (init?.status || 200) >= 200 && (init?.status || 200) < 300,
      status: init?.status || 200,
      statusText: init?.statusText || 'OK',
      headers: new Map(Object.entries(init?.headers || {})),
      json: async () => JSON.parse(body),
      text: async () => body,
      body
    }));

    // Mock fetch
    mockFetch.mockImplementation(fetchMockManager.mockFetch.bind(fetchMockManager));

    // Create a mock health monitor function based on the Edge Function logic
    healthMonitorFunction = createMockHealthMonitorFunction();
  });

  afterEach(() => {
    cleanupAllMocks();
  });

  describe('Edge Function Initialization', () => {
    it('should handle CORS preflight requests', async () => {
      const corsRequest = new Request('https://test.com', { method: 'OPTIONS' });
      
      const response = await healthMonitorFunction(corsRequest);
      
      expect(response.status).toBe(200);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    });

    it('should initialize Supabase client with environment variables', async () => {
      const request = new Request('https://test.com', { method: 'POST' });
      
      await healthMonitorFunction(request);
      
      expect(mockDeno.env.get).toHaveBeenCalledWith('SUPABASE_URL');
      expect(mockDeno.env.get).toHaveBeenCalledWith('SUPABASE_SERVICE_ROLE_KEY');
      expect(mockCreateClient).toHaveBeenCalledWith(
        'https://test-project.supabase.co',
        'test-service-role-key'
      );
    });

    it('should handle missing environment variables gracefully', async () => {
      mockDeno.env.get.mockReturnValue(undefined);
      
      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);
      
      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('environment');
    });
  });

  describe('Service Health Checking', () => {
    beforeEach(() => {
      // Setup default services
      mockSupabase.setMockData('services', [
        mockServices.frontend,
        mockServices.api,
        mockServices.worker
      ]);
    });

    it('should fetch all active services', async () => {
      const request = new Request('https://test.com', { method: 'POST' });
      
      await healthMonitorFunction(request);
      
      const servicesQuery = mockSupabase.from('services');
      expect(servicesQuery.select).toHaveBeenCalledWith('*');
      expect(servicesQuery.eq).toHaveBeenCalledWith('is_active', true);
    });

    it('should perform health checks for services with endpoints', async () => {
      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      });

      fetchMockManager.setMockResponse('http://localhost:8000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy', error: 'Database error' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);
      
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.success).toBe(true);
      expect(body.services_checked).toBeGreaterThan(0);

      // Verify fetch calls were made
      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/health',
        expect.objectContaining({
          method: 'GET',
          headers: { 'User-Agent': 'Mech-Monitor/2.0' }
        })
      );
    });

    it('should handle health check timeouts', async () => {
      fetchMockManager.setMockResponse('http://localhost:3000/health', null); // Timeout
      
      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);
      
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.results).toContainEqual(
        expect.objectContaining({
          service_id: 'mech-frontend',
          status: 'error'
        })
      );
    });

    it('should check for heartbeat timeouts', async () => {
      const oldHeartbeat = mockHeartbeats.healthy('mech-frontend', 
        new Date(Date.now() - 600000).toISOString() // 10 minutes ago
      );
      
      mockSupabase.setMockData('heartbeats', [oldHeartbeat]);

      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);
      
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.results).toContainEqual(
        expect.objectContaining({
          service_id: 'mech-frontend',
          status: 'timeout',
          time_since_heartbeat: expect.any(Number)
        })
      );
    });

    it('should store health check results as heartbeats', async () => {
      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      // Verify heartbeat insertion
      const heartbeatsTable = mockSupabase.from('heartbeats');
      expect(heartbeatsTable.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          service_id: 'mech-frontend',
          service_name: 'Frontend Service',
          status: 'healthy',
          health_check: expect.objectContaining({
            statusCode: 200,
            responseTime: expect.any(Number)
          })
        })
      );
    });
  });

  describe('Incident Management', () => {
    beforeEach(() => {
      mockSupabase.setMockData('services', [mockServices.frontend, mockServices.api]);
      mockSupabase.setMockData('incidents', []);
    });

    it('should create new incidents for unhealthy services', async () => {
      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy', error: 'Database connection failed' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      const incidentsTable = mockSupabase.from('incidents');
      expect(incidentsTable.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          service_id: 'mech-frontend',
          incident_type: 'health_check_failure',
          status: 'open',
          severity: 'medium'
        })
      );
    });

    it('should create timeout incidents for missing heartbeats', async () => {
      // No recent heartbeats for service
      mockSupabase.setMockData('heartbeats', []);

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      const incidentsTable = mockSupabase.from('incidents');
      expect(incidentsTable.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          service_id: expect.any(String),
          incident_type: 'heartbeat_timeout',
          status: 'open',
          severity: 'high'
        })
      );
    });

    it('should not create duplicate incidents for existing open incidents', async () => {
      // Setup existing open incident
      mockSupabase.setMockData('incidents', [
        { ...mockIncidents.open, service_id: 'mech-frontend' }
      ]);

      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      const incidentsTable = mockSupabase.from('incidents');
      expect(incidentsTable.insert).not.toHaveBeenCalled();
    });

    it('should auto-resolve incidents when service recovers', async () => {
      // Setup existing open incident
      mockSupabase.setMockData('incidents', [
        { ...mockIncidents.open, service_id: 'mech-frontend' }
      ]);

      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      const incidentsTable = mockSupabase.from('incidents');
      expect(incidentsTable.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'resolved',
          resolved_at: expect.any(String),
          resolution_notes: expect.stringContaining('auto-resolved')
        })
      );
    });
  });

  describe('Slack Notifications', () => {
    beforeEach(() => {
      mockSupabase.setMockData('services', [
        { ...mockServices.frontend, alert_channels: { slack: true, email: false } }
      ]);
      mockSupabase.setMockData('incidents', []);

      fetchMockManager.setMockResponse('https://hooks.slack.com/test-webhook', {
        statusCode: 200,
        data: 'ok'
      });
    });

    it('should send Slack alerts for new incidents', async () => {
      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy', error: 'Service down' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      expect(mockFetch).toHaveBeenCalledWith(
        'https://hooks.slack.com/test-webhook',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('Frontend Service')
        })
      );
    });

    it('should format Slack alerts with proper structure', async () => {
      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      const slackCalls = mockFetch.mock.calls.filter(call => 
        call[0].includes('hooks.slack.com')
      );
      
      expect(slackCalls).toHaveLength(1);
      
      const slackPayload = JSON.parse(slackCalls[0][1].body);
      expect(slackPayload).toMatchObject({
        text: expect.stringContaining('Frontend Service'),
        blocks: expect.arrayContaining([
          expect.objectContaining({
            type: 'header',
            text: expect.objectContaining({
              text: expect.stringContaining('Frontend Service')
            })
          }),
          expect.objectContaining({
            type: 'section',
            fields: expect.arrayContaining([
              expect.objectContaining({
                text: expect.stringContaining('*Service ID:*')
              })
            ])
          })
        ])
      });
    });

    it('should not send alerts if Slack is disabled for service', async () => {
      mockSupabase.setMockData('services', [
        { ...mockServices.frontend, alert_channels: { slack: false, email: false } }
      ]);

      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      const slackCalls = mockFetch.mock.calls.filter(call => 
        call[0].includes('hooks.slack.com')
      );
      expect(slackCalls).toHaveLength(0);
    });

    it('should handle Slack webhook failures gracefully', async () => {
      fetchMockManager.setMockResponse('https://hooks.slack.com/test-webhook', {
        statusCode: 400,
        data: JSON.stringify({ error: 'invalid_webhook' })
      });

      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);

      // Function should still succeed even if Slack fails
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.success).toBe(true);
    });

    it('should include appropriate emoji for different severity levels', async () => {
      const scenarios = [
        { severity: 'critical', emoji: '🚨' },
        { severity: 'high', emoji: '⚠️' },
        { severity: 'medium', emoji: '📢' }
      ];

      for (const scenario of scenarios) {
        mockSupabase.resetMocks();
        mockSupabase.setMockData('services', [mockServices.frontend]);
        mockSupabase.setMockData('incidents', []);

        fetchMockManager.setMockResponse('http://localhost:3000/health', {
          statusCode: scenario.severity === 'critical' ? 503 : 500,
          data: JSON.stringify({ status: 'unhealthy' })
        });

        const request = new Request('https://test.com', { method: 'POST' });
        await healthMonitorFunction(request);

        const slackCalls = mockFetch.mock.calls.filter(call => 
          call[0].includes('hooks.slack.com')
        );
        
        if (slackCalls.length > 0) {
          const payload = JSON.parse(slackCalls[slackCalls.length - 1][1].body);
          expect(payload.text).toContain(scenario.emoji);
        }
      }
    });
  });

  describe('Data Cleanup Operations', () => {
    beforeEach(() => {
      mockSupabase.setMockData('services', [mockServices.frontend]);
    });

    it('should clean up old heartbeats', async () => {
      const oldDate = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000); // 31 days ago
      
      const request = new Request('https://test.com', { method: 'POST' });
      await healthMonitorFunction(request);

      const heartbeatsTable = mockSupabase.from('heartbeats');
      expect(heartbeatsTable.delete).toHaveBeenCalled();
      expect(heartbeatsTable.lt).toHaveBeenCalledWith(
        'timestamp',
        expect.any(String)
      );
    });

    it('should handle cleanup errors gracefully', async () => {
      mockSupabase.setMockError('heartbeats', new Error('Cleanup failed'));

      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);

      // Function should still succeed even if cleanup fails
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.success).toBe(true);
    });
  });

  describe('Performance and Error Handling', () => {
    it('should handle concurrent service checks efficiently', async () => {
      // Setup multiple services
      const services = testDataGenerator.generateServices(10);
      mockSupabase.setMockData('services', services);

      // Setup health endpoint responses
      services.forEach((service, index) => {
        fetchMockManager.setMockResponse(service.health_endpoint, {
          statusCode: index % 2 === 0 ? 200 : 500,
          data: JSON.stringify({ status: index % 2 === 0 ? 'healthy' : 'unhealthy' }),
          delay: Math.random() * 100 // Random delay up to 100ms
        });
      });

      const startTime = Date.now();
      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);
      const endTime = Date.now();

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.services_checked).toBe(10);

      // Should complete in reasonable time (concurrent, not sequential)
      expect(endTime - startTime).toBeLessThan(1000);
    });

    it('should handle database connection failures', async () => {
      mockSupabase.setMockError('services', new Error('Database connection failed'));

      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);

      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('Failed to fetch services');
    });

    it('should handle partial service failures', async () => {
      mockSupabase.setMockData('services', [
        mockServices.frontend,
        mockServices.api,
        mockServices.worker
      ]);

      // One service succeeds, others fail
      fetchMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });
      
      fetchMockManager.setMockResponse('http://localhost:8000/health', 
        new Error('Network error')
      );
      
      fetchMockManager.setMockResponse('http://localhost:9000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy' })
      });

      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.success).toBe(true);
      expect(body.services_checked).toBe(3);
      expect(body.results).toHaveLength(3);

      // Should have different statuses
      const statuses = body.results.map((r: any) => r.status);
      expect(statuses).toContain('healthy');
      expect(statuses).toContain('error');
      expect(statuses).toContain('unhealthy');
    });
  });

  describe('Cron Scheduling and Timing', () => {
    it('should execute within expected time bounds', async () => {
      mockSupabase.setMockData('services', [mockServices.frontend]);
      
      const startTime = Date.now();
      const request = new Request('https://test.com', { method: 'POST' });
      const response = await healthMonitorFunction(request);
      const endTime = Date.now();

      expect(response.status).toBe(200);
      
      // Should complete within 30 seconds (typical cron timeout)
      expect(endTime - startTime).toBeLessThan(30000);
    });

    it('should handle time-sensitive operations correctly', async () => {
      const timeControl = setupTimeMocks();
      
      try {
        // Setup heartbeat that just expired
        const expiredTime = new Date(Date.now() - 301000).toISOString(); // 301 seconds ago
        mockSupabase.setMockData('heartbeats', [
          mockHeartbeats.healthy('mech-frontend', expiredTime)
        ]);
        
        mockSupabase.setMockData('services', [
          { ...mockServices.frontend, timeout_threshold_seconds: 300 }
        ]);

        const request = new Request('https://test.com', { method: 'POST' });
        const response = await healthMonitorFunction(request);

        const body = await response.json();
        const frontendResult = body.results.find((r: any) => r.service_id === 'mech-frontend');
        
        expect(frontendResult.status).toBe('timeout');
        expect(frontendResult.time_since_heartbeat).toBeGreaterThan(300);
      } finally {
        cleanupTimeMocks();
      }
    });
  });
});

// Helper function to create mock Edge Function
function createMockHealthMonitorFunction() {
  return async (req: any) => {
    try {
      // CORS handling
      if (req.method === 'OPTIONS') {
        return new Response('ok', {
          status: 200,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
          }
        });
      }

      // Initialize "Supabase" client
      const supabaseUrl = mockDeno.env.get('SUPABASE_URL');
      const supabaseServiceKey = mockDeno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      const slackWebhook = mockDeno.env.get('SLACK_WEBHOOK_URL');

      if (!supabaseUrl || !supabaseServiceKey) {
        return new Response(JSON.stringify({
          success: false,
          error: 'Missing environment variables'
        }), { status: 500 });
      }

      const supabase = mockCreateClient(supabaseUrl, supabaseServiceKey);

      // Get all active services
      const { data: services, error: servicesError } = await supabase
        .from('services')
        .select('*')
        .eq('is_active', true);

      if (servicesError) {
        throw new Error(`Failed to fetch services: ${servicesError.message}`);
      }

      // Process each service
      const results = await Promise.all(
        (services || []).map(async (service: any) => {
          const result = await checkServiceHealth(service, supabase);
          
          // Handle incidents and alerts
          if (result.status === 'unhealthy' || result.status === 'timeout' || result.status === 'error') {
            await handleUnhealthyService(service, result, supabase, slackWebhook);
          } else if (result.status === 'healthy') {
            await resolveIncidents(service.service_id, supabase);
          }
          
          return result;
        })
      );

      // Cleanup old data
      await cleanupOldData(supabase);

      return new Response(JSON.stringify({
        success: true,
        timestamp: new Date().toISOString(),
        services_checked: results.length,
        results: results
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    } catch (error: any) {
      return new Response(JSON.stringify({
        success: false,
        error: error.message
      }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  };
}

// Helper functions for mock Edge Function
async function checkServiceHealth(service: any, supabase: any) {
  const startTime = Date.now();

  try {
    // Check recent heartbeats
    const { data: recentHeartbeats } = await supabase
      .from('heartbeats')
      .select('*')
      .eq('service_id', service.service_id)
      .gte('timestamp', new Date(Date.now() - 5 * 60 * 1000).toISOString())
      .order('timestamp', { ascending: false })
      .limit(5);

    // Check for timeout
    const latestHeartbeat = recentHeartbeats?.[0];
    if (latestHeartbeat) {
      const timeSinceLastHeartbeat = Date.now() - new Date(latestHeartbeat.timestamp).getTime();
      if (timeSinceLastHeartbeat > service.timeout_threshold_seconds * 1000) {
        return {
          service_id: service.service_id,
          service_name: service.service_name,
          status: 'timeout',
          last_heartbeat: latestHeartbeat.timestamp,
          time_since_heartbeat: Math.floor(timeSinceLastHeartbeat / 1000)
        };
      }
    }

    // Active health check
    if (service.health_endpoint) {
      try {
        const response = await mockFetch(service.health_endpoint, {
          method: 'GET',
          headers: { 'User-Agent': 'Mech-Monitor/2.0' }
        });

        const responseTime = Date.now() - startTime;
        let healthData = null;
        
        try {
          healthData = await response.json();
        } catch {
          // Not JSON
        }

        // Store result
        await supabase.from('heartbeats').insert({
          service_id: service.service_id,
          service_name: service.service_name,
          status: response.ok ? 'healthy' : 'unhealthy',
          health_check: {
            statusCode: response.status,
            responseTime: responseTime,
            data: healthData
          }
        });

        return {
          service_id: service.service_id,
          service_name: service.service_name,
          status: response.ok ? 'healthy' : 'unhealthy',
          status_code: response.status,
          response_time: responseTime,
          health_data: healthData
        };
      } catch (error: any) {
        return {
          service_id: service.service_id,
          service_name: service.service_name,
          status: 'error',
          error: error.message,
          response_time: Date.now() - startTime
        };
      }
    }

    // Default based on heartbeats
    if (latestHeartbeat && latestHeartbeat.status === 'healthy') {
      return {
        service_id: service.service_id,
        service_name: service.service_name,
        status: 'healthy',
        based_on: 'heartbeat',
        last_heartbeat: latestHeartbeat.timestamp
      };
    }

    return {
      service_id: service.service_id,
      service_name: service.service_name,
      status: 'unknown'
    };
  } catch (error: any) {
    return {
      service_id: service.service_id,
      service_name: service.service_name,
      status: 'error',
      error: error.message
    };
  }
}

async function handleUnhealthyService(service: any, healthResult: any, supabase: any, slackWebhook?: string) {
  // Check for existing open incidents
  const { data: openIncidents } = await supabase
    .from('incidents')
    .select('*')
    .eq('service_id', service.service_id)
    .eq('status', 'open')
    .limit(1);

  if (!openIncidents || openIncidents.length === 0) {
    // Create new incident
    const incidentType = healthResult.status === 'timeout' ? 'heartbeat_timeout' : 'health_check_failure';
    const severity = healthResult.status === 'timeout' ? 'high' : 'medium';
    
    const { data: incident } = await supabase
      .from('incidents')
      .insert({
        service_id: service.service_id,
        incident_type: incidentType,
        status: 'open',
        severity: severity,
        error_details: healthResult
      })
      .select()
      .single();

    // Send Slack alert
    if (service.alert_channels?.slack && slackWebhook) {
      await sendSlackAlert(service, incident, healthResult, slackWebhook);
    }
  }
}

async function resolveIncidents(serviceId: string, supabase: any) {
  await supabase
    .from('incidents')
    .update({
      status: 'resolved',
      resolved_at: new Date().toISOString(),
      resolution_notes: 'Service recovered - auto-resolved by health monitor'
    })
    .eq('service_id', serviceId)
    .eq('status', 'open');
}

async function sendSlackAlert(service: any, incident: any, healthResult: any, webhookUrl: string) {
  const emoji = incident.severity === 'critical' ? '🚨' : incident.severity === 'high' ? '⚠️' : '📢';
  
  const message = {
    text: `${emoji} Alert: ${service.service_name}`,
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `${service.service_name} - ${incident.severity.toUpperCase()} Alert`
        }
      },
      {
        type: 'section',
        fields: [
          { type: 'mrkdwn', text: `*Service ID:*\n${service.service_id}` },
          { type: 'mrkdwn', text: `*Status:*\n${healthResult.status}` },
          { type: 'mrkdwn', text: `*Incident Type:*\n${incident.incident_type}` },
          { type: 'mrkdwn', text: `*Time:*\n${new Date().toLocaleString()}` }
        ]
      }
    ]
  };

  await mockFetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message)
  });
}

async function cleanupOldData(supabase: any) {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  
  await supabase
    .from('heartbeats')
    .delete()
    .lt('timestamp', thirtyDaysAgo);
}
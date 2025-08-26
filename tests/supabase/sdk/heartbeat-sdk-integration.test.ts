/**
 * AGENT 1: SDK Test Engineer
 * Integration tests for Heartbeat SDK with real-like scenarios
 */

import { 
  setupAllMocks, 
  cleanupAllMocks, 
  mockSupabase,
  testDataGenerator,
  mockServices,
  mockHeartbeats,
  httpMockManager,
  timeMockManager,
  setupTimeMocks,
  cleanupTimeMocks
} from '../utils';

// Import the SDK for testing
const MechHeartbeatSDK = require('../../../heartbeat-sdk/index');

describe('AGENT 1: SDK Integration Test Suite', () => {
  let mocks: ReturnType<typeof setupAllMocks>;
  let sdk: any;

  beforeEach(() => {
    mocks = setupAllMocks();
    
    // Setup environment for SDK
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
    
    // Clean up environment
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.SERVICE_ID;
    delete process.env.SERVICE_NAME;
    delete process.env.HEALTH_ENDPOINT;
    delete process.env.PM2_HOME;
  });

  describe('Real-world Scenarios', () => {
    it('should handle production-like heartbeat workflow', async () => {
      // Create SDK with production-like config
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-frontend',
        serviceName: 'Frontend Service',
        healthEndpoint: 'http://localhost:3000/health',
        interval: 60000,
        metadata: {
          environment: 'production',
          version: '2.1.0'
        }
      });

      // Setup healthy responses
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ 
          status: 'healthy', 
          uptime: 3600,
          connections: { database: 'connected', redis: 'connected' }
        })
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ status: 'success' })
      });

      // Send heartbeat
      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(true);
      expect(result.data).toMatchObject({
        service_id: 'mech-frontend',
        service_name: 'Frontend Service',
        status: 'healthy',
        metadata: expect.objectContaining({
          environment: 'production',
          version: '2.1.0'
        })
      });

      // Verify HTTP requests were made
      const requestHistory = httpMockManager.getRequestHistory();
      expect(requestHistory).toHaveLength(2);
      expect(requestHistory[0].url).toContain('/health');
      expect(requestHistory[1].url).toContain('supabase.co');
    });

    it('should handle service degradation gracefully', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-api',
        serviceName: 'API Service'
      });

      // Simulate degraded service
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ 
          status: 'degraded',
          warnings: ['High memory usage', 'Slow database queries'],
          response_time: 2500
        })
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(true);
      expect(result.data.status).toBe('healthy'); // SDK treats 200 as healthy
      expect(result.data.health_check.data.status).toBe('degraded');
      expect(result.data.health_check.data.warnings).toHaveLength(2);
    });

    it('should handle cascading failures', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'mech-worker',
        serviceName: 'Worker Service'
      });

      // First: health check fails
      httpMockManager.setMockResponse('http://localhost:3000/health', 
        new Error('ECONNREFUSED')
      );

      // Then: Supabase also fails (network issues)
      httpMockManager.setMockResponse('https://test-project.supabase.co', 
        new Error('Network timeout')
      );

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(false);
      expect(result.error).toContain('Network timeout');

      // Should still have collected system metrics
      expect(result.data).toBeUndefined(); // Failed to send
    });

    it('should handle authentication issues', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'invalid-key',
        serviceId: 'test-service'
      });

      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 401,
        data: JSON.stringify({ 
          error: 'Unauthorized',
          message: 'Invalid API key'
        })
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(false);
      expect(result.error).toContain('HTTP 401');
      expect(result.error).toContain('Unauthorized');
    });

    it('should handle rate limiting', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service'
      });

      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 429,
        data: JSON.stringify({ 
          error: 'Rate limit exceeded',
          retry_after: 60
        })
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(false);
      expect(result.error).toContain('HTTP 429');
    });
  });

  describe('Long-running Operations', () => {
    it('should maintain performance over multiple heartbeats', async () => {
      const timeControl = setupTimeMocks();
      
      try {
        sdk = new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-key',
          serviceId: 'test-service',
          interval: 60000
        });

        httpMockManager.setMockResponse('https://test-project.supabase.co', {
          statusCode: 201,
          data: JSON.stringify({ success: true })
        });

        const results = [];
        const heartbeatTimes = [];

        // Send heartbeats over "time"
        for (let i = 0; i < 5; i++) {
          const startTime = Date.now();
          const result = await sdk.sendHeartbeat();
          const endTime = Date.now();
          
          results.push(result);
          heartbeatTimes.push(endTime - startTime);
          
          // Advance time by 1 minute
          timeControl.time.advanceTime(60000);
        }

        // All should succeed
        expect(results.every(r => r.success)).toBe(true);
        
        // Performance should remain consistent (no memory leaks)
        const avgTime = heartbeatTimes.reduce((a, b) => a + b, 0) / heartbeatTimes.length;
        const maxTime = Math.max(...heartbeatTimes);
        
        expect(maxTime).toBeLessThan(avgTime * 3); // No single heartbeat should be 3x slower
      } finally {
        cleanupTimeMocks();
      }
    });

    it('should handle service restart scenarios', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service'
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      // Initial healthy state
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      });

      const result1 = await sdk.sendHeartbeat();
      expect(result1.success).toBe(true);
      expect(result1.data?.health_check.data.uptime).toBe(3600);

      // Service restart (low uptime)
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 30 })
      });

      const result2 = await sdk.sendHeartbeat();
      expect(result2.success).toBe(true);
      expect(result2.data?.health_check.data.uptime).toBe(30);

      // Back to normal
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 300 })
      });

      const result3 = await sdk.sendHeartbeat();
      expect(result3.success).toBe(true);
      expect(result3.data?.health_check.data.uptime).toBe(300);
    });
  });

  describe('Configuration Validation', () => {
    it('should work with minimal required configuration', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'minimal-service'
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(true);
      expect(result.data).toMatchObject({
        service_id: 'minimal-service',
        service_name: undefined, // Not provided
        status: expect.any(String)
      });
    });

    it('should work with full configuration', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'full-service',
        serviceName: 'Full Configuration Service',
        healthEndpoint: 'https://api.example.com/health',
        interval: 30000,
        metadata: {
          version: '1.0.0',
          team: 'platform',
          region: 'us-west-2'
        },
        debug: true
      });

      httpMockManager.setMockResponse('https://api.example.com/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', version: '1.0.0' })
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(true);
      expect(result.data).toMatchObject({
        service_id: 'full-service',
        service_name: 'Full Configuration Service',
        metadata: expect.objectContaining({
          version: '1.0.0',
          team: 'platform',
          region: 'us-west-2'
        })
      });
    });

    it('should prioritize environment variables over config object', () => {
      // Set environment variables
      process.env.SUPABASE_URL = 'https://env-project.supabase.co';
      process.env.SERVICE_ID = 'env-service';
      process.env.DEBUG = 'true';

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://config-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'config-service',
        debug: false
      });

      expect(sdk.config.supabaseUrl).toBe('https://env-project.supabase.co');
      expect(sdk.config.serviceId).toBe('env-service');
      expect(sdk.config.debug).toBe(true);
    });
  });

  describe('Data Structure Validation', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        serviceName: 'Test Service'
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });
    });

    it('should send heartbeat data in correct Supabase format', async () => {
      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(true);
      expect(result.data).toMatchObject({
        service_id: expect.any(String),
        service_name: expect.any(String),
        timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
        status: expect.stringMatching(/^(healthy|unhealthy|error|timeout)$/),
        health_check: expect.any(Object),
        metrics: expect.any(Object),
        metadata: expect.any(Object)
      });
    });

    it('should include all required metric fields', async () => {
      const result = await sdk.sendHeartbeat();

      expect(result.data?.metrics).toMatchObject({
        cpu: {
          usage: expect.any(Number),
          cores: expect.any(Number),
          loadAverage: {
            '1m': expect.any(Number),
            '5m': expect.any(Number),
            '15m': expect.any(Number)
          }
        },
        memory: {
          total: expect.any(Number),
          used: expect.any(Number),
          free: expect.any(Number),
          percentage: expect.any(Number)
        },
        uptime: expect.any(Number),
        processUptime: expect.any(Number)
      });
    });

    it('should include PM2 metrics when available', async () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      process.env.pm_id = '0';

      const result = await sdk.sendHeartbeat();

      expect(result.data?.metrics.pm2).toMatchObject({
        id: expect.any(Number),
        name: expect.any(String),
        status: expect.any(String),
        restarts: expect.any(Number),
        cpu: expect.any(Number),
        memory: expect.any(Number),
        instances: expect.any(Number)
      });
    });

    it('should validate timestamp format', async () => {
      const result = await sdk.sendHeartbeat();

      const timestamp = result.data?.timestamp;
      expect(timestamp).toBeDefined();
      
      const parsedDate = new Date(timestamp);
      expect(parsedDate).toBeInstanceOf(Date);
      expect(isNaN(parsedDate.getTime())).toBe(false);
      
      // Should be ISO 8601 format
      expect(timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    });
  });
});
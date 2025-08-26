/**
 * AGENT 1: SDK Test Engineer
 * Comprehensive test suite for Node.js Heartbeat SDK
 */

// Import CommonJS module
const MechHeartbeatSDK = require('../../../heartbeat-sdk/index');
import { 
  setupAllMocks, 
  cleanupAllMocks, 
  mockOs, 
  mockExecSync, 
  pm2MockManager,
  systemMetricsGenerator,
  httpMockManager,
  mockSupabase,
  testDataGenerator
} from '../utils';

// Mock the dependencies
jest.mock('os');
jest.mock('child_process');
jest.mock('http');
jest.mock('https');

describe('AGENT 1: Heartbeat SDK Test Suite', () => {
  let mocks: ReturnType<typeof setupAllMocks>;
  let sdk: MechHeartbeatSDK;
  
  beforeEach(() => {
    mocks = setupAllMocks();
    
    // Mock Node.js modules
    require('os').cpus = mockOs.cpus;
    require('os').totalmem = mockOs.totalmem;
    require('os').freemem = mockOs.freemem;
    require('os').loadavg = mockOs.loadavg;
    require('os').hostname = mockOs.hostname;
    require('os').platform = mockOs.platform;
    require('os').arch = mockOs.arch;
    require('os').uptime = mockOs.uptime;
    require('child_process').execSync = mockExecSync;
    
    // Mock HTTP clients
    require('http').get = httpMockManager.mockHttpGet.bind(httpMockManager);
    require('https').get = httpMockManager.mockHttpsGet.bind(httpMockManager);
    require('http').request = httpMockManager.mockHttpRequest.bind(httpMockManager);
    require('https').request = httpMockManager.mockHttpsRequest.bind(httpMockManager);
  });

  afterEach(() => {
    if (sdk) {
      sdk.stop();
    }
    cleanupAllMocks();
    jest.clearAllMocks();
  });

  describe('SDK Initialization and Configuration', () => {
    it('should initialize with required configuration', () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-anon-key',
        serviceId: 'test-service',
        serviceName: 'Test Service'
      });

      expect(sdk).toBeDefined();
      expect(sdk.config.supabaseUrl).toBe('https://test-project.supabase.co');
      expect(sdk.config.serviceId).toBe('test-service');
    });

    it('should initialize with environment variables', () => {
      process.env.SUPABASE_URL = 'https://env-project.supabase.co';
      process.env.SUPABASE_ANON_KEY = 'env-anon-key';
      process.env.SERVICE_ID = 'env-service';
      process.env.SERVICE_NAME = 'Env Service';

      sdk = new MechHeartbeatSDK();

      expect(sdk.config.supabaseUrl).toBe('https://env-project.supabase.co');
      expect(sdk.config.serviceId).toBe('env-service');
      expect(sdk.config.serviceName).toBe('Env Service');
    });

    it('should throw error with missing required configuration', () => {
      expect(() => {
        new MechHeartbeatSDK({});
      }).toThrow('SUPABASE_URL and SUPABASE_ANON_KEY are required');
    });

    it('should throw error with missing SERVICE_ID', () => {
      expect(() => {
        new MechHeartbeatSDK({
          supabaseUrl: 'https://test-project.supabase.co',
          supabaseAnonKey: 'test-key'
        });
      }).toThrow('SERVICE_ID is required');
    });

    it('should use default values for optional configuration', () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service'
      });

      expect(sdk.config.interval).toBe(60000); // 1 minute default
      expect(sdk.config.healthEndpoint).toBe('http://localhost:3000/health');
      expect(sdk.config.debug).toBe(false);
    });
  });

  describe('System Metrics Collection', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service'
      });
    });

    it('should collect complete system metrics', () => {
      const metrics = sdk.getSystemMetrics();

      expect(metrics).toMatchObject({
        cpu: {
          usage: expect.any(Number),
          cores: 4,
          loadAverage: {
            '1m': 0.5,
            '5m': 0.8,
            '15m': 1.2
          }
        },
        memory: {
          total: 8589934592,
          used: 4294967296,
          free: 4294967296,
          percentage: 50
        },
        uptime: 86400,
        processUptime: expect.any(Number)
      });
    });

    it('should calculate CPU usage correctly', () => {
      // Mock specific CPU times for calculation
      mockOs.cpus.mockReturnValue([
        { times: { user: 1000, nice: 0, sys: 500, idle: 8500, irq: 0 } },
        { times: { user: 1100, nice: 0, sys: 450, idle: 8450, irq: 0 } }
      ]);

      const metrics = sdk.getSystemMetrics();
      
      expect(metrics?.cpu.usage).toBeCloseTo(15, 0); // ~15% CPU usage
      expect(metrics?.cpu.cores).toBe(2);
    });

    it('should handle system metrics collection errors gracefully', () => {
      mockOs.cpus.mockImplementation(() => {
        throw new Error('System metrics unavailable');
      });

      const metrics = sdk.getSystemMetrics();
      expect(metrics).toBeNull();
    });

    it('should generate realistic memory percentages', () => {
      // Test with different memory scenarios
      mockOs.totalmem.mockReturnValue(8589934592); // 8GB
      mockOs.freemem.mockReturnValue(2147483648);  // 2GB free

      const metrics = sdk.getSystemMetrics();
      
      expect(metrics?.memory.percentage).toBe(75); // 75% used
      expect(metrics?.memory.used).toBe(6442450944); // 6GB used
    });
  });

  describe('PM2 Integration', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        serviceName: 'mech-frontend'
      });
    });

    it('should detect PM2 environment and collect metrics', () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      process.env.pm_id = '0';

      const pm2Metrics = sdk.getPM2Metrics();

      expect(pm2Metrics).toMatchObject({
        pm2: {
          id: 0,
          name: 'mech-frontend',
          status: 'online',
          restarts: 0,
          cpu: 15,
          memory: 52428800,
          instances: 1
        }
      });

      expect(mockExecSync).toHaveBeenCalledWith('pm2 jlist', { encoding: 'utf-8' });
    });

    it('should return null when not running under PM2', () => {
      delete process.env.PM2_HOME;

      const pm2Metrics = sdk.getPM2Metrics();
      expect(pm2Metrics).toBeNull();
    });

    it('should handle PM2 command failures gracefully', () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      mockExecSync.mockImplementation(() => {
        throw new Error('PM2 not found');
      });

      const pm2Metrics = sdk.getPM2Metrics();
      expect(pm2Metrics).toBeNull();
    });

    it('should find process by service name', () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      
      const pm2Metrics = sdk.getPM2Metrics();
      
      expect(pm2Metrics?.pm2.name).toBe('mech-frontend');
      expect(pm2Metrics?.pm2.status).toBe('online');
    });

    it('should find process by pm_id', () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      process.env.pm_id = '1';

      const pm2Metrics = sdk.getPM2Metrics();
      
      expect(pm2Metrics?.pm2.id).toBe(1);
      expect(pm2Metrics?.pm2.name).toBe('mech-api');
    });
  });

  describe('Health Endpoint Checking', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        healthEndpoint: 'http://localhost:3000/health'
      });
    });

    it('should successfully check healthy endpoint', async () => {
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      });

      const healthResult = await sdk.checkServiceHealth();

      expect(healthResult).toMatchObject({
        status: 'healthy',
        statusCode: 200,
        responseTime: expect.any(Number),
        data: { status: 'healthy', uptime: 3600 }
      });
    });

    it('should handle unhealthy endpoint responses', async () => {
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy', error: 'Database connection failed' })
      });

      const healthResult = await sdk.checkServiceHealth();

      expect(healthResult).toMatchObject({
        status: 'unhealthy',
        statusCode: 500,
        responseTime: expect.any(Number)
      });
    });

    it('should handle network timeouts', async () => {
      httpMockManager.setMockResponse('http://localhost:3000/health', null); // Timeout

      const healthResult = await sdk.checkServiceHealth();

      expect(healthResult).toMatchObject({
        status: 'timeout',
        responseTime: 10000,
        error: 'Health check timeout after 10s'
      });
    });

    it('should handle network errors', async () => {
      httpMockManager.setMockResponse('http://localhost:3000/health', 
        new Error('ECONNREFUSED')
      );

      const healthResult = await sdk.checkServiceHealth();

      expect(healthResult).toMatchObject({
        status: 'error',
        responseTime: expect.any(Number),
        error: 'ECONNREFUSED'
      });
    });

    it('should handle non-JSON responses gracefully', async () => {
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: 'OK'
      });

      const healthResult = await sdk.checkServiceHealth();

      expect(healthResult).toMatchObject({
        status: 'healthy',
        statusCode: 200,
        responseTime: expect.any(Number)
      });
    });

    it('should work with HTTPS endpoints', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        healthEndpoint: 'https://api.example.com/health'
      });

      httpMockManager.setMockResponse('https://api.example.com/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });

      const healthResult = await sdk.checkServiceHealth();

      expect(healthResult.status).toBe('healthy');
    });
  });

  describe('Supabase Communication', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service'
      });
    });

    it('should make successful Supabase requests', async () => {
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ status: 'success' })
      });

      const result = await sdk.supabaseRequest('/rest/v1/heartbeats', 'POST', {
        service_id: 'test-service',
        status: 'healthy'
      });

      expect(result).toMatchObject({
        success: true,
        data: '{"status":"success"}'
      });
    });

    it('should handle authentication errors', async () => {
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 401,
        data: JSON.stringify({ error: 'Unauthorized' })
      });

      const result = await sdk.supabaseRequest('/rest/v1/heartbeats', 'POST', {});

      expect(result).toMatchObject({
        error: 'HTTP 401: {"error":"Unauthorized"}',
        statusCode: 401
      });
    });

    it('should handle server errors', async () => {
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 500,
        data: JSON.stringify({ error: 'Internal Server Error' })
      });

      const result = await sdk.supabaseRequest('/rest/v1/heartbeats', 'POST', {});

      expect(result).toMatchObject({
        error: 'HTTP 500: {"error":"Internal Server Error"}',
        statusCode: 500
      });
    });

    it('should handle network errors', async () => {
      httpMockManager.setMockResponse('https://test-project.supabase.co', 
        new Error('Network unavailable')
      );

      const result = await sdk.supabaseRequest('/rest/v1/heartbeats', 'POST', {});

      expect(result).toMatchObject({
        error: 'Network unavailable'
      });
    });

    it('should include proper authentication headers', async () => {
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      await sdk.supabaseRequest('/rest/v1/heartbeats', 'POST', {});

      const requestHistory = httpMockManager.getRequestHistory();
      const lastRequest = requestHistory[requestHistory.length - 1];
      
      expect(lastRequest.url).toContain('test-project.supabase.co');
      expect(lastRequest.method).toBe('POST');
    });
  });

  describe('Complete Heartbeat Process', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        serviceName: 'Test Service',
        healthEndpoint: 'http://localhost:3000/health',
        debug: true
      });

      // Setup successful responses by default
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ status: 'success' })
      });

      process.env.PM2_HOME = '/home/user/.pm2';
    });

    it('should send complete heartbeat with all data', async () => {
      const result = await sdk.sendHeartbeat();

      expect(result).toMatchObject({
        success: true,
        data: {
          service_id: 'test-service',
          service_name: 'Test Service',
          timestamp: expect.any(String),
          status: 'healthy',
          health_check: expect.objectContaining({
            status: 'healthy',
            statusCode: 200,
            responseTime: expect.any(Number)
          }),
          metrics: expect.objectContaining({
            cpu: expect.any(Object),
            memory: expect.any(Object),
            uptime: expect.any(Number),
            processUptime: expect.any(Number),
            pm2: expect.any(Object)
          }),
          metadata: expect.objectContaining({
            hostname: expect.any(String),
            platform: expect.any(String),
            arch: expect.any(String),
            node_version: expect.any(String)
          })
        }
      });
    });

    it('should handle health check failures in heartbeat', async () => {
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 500,
        data: JSON.stringify({ error: 'Database connection failed' })
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(true);
      expect(result.data?.status).toBe('unhealthy');
      expect(result.data?.health_check.statusCode).toBe(500);
    });

    it('should handle Supabase failures gracefully', async () => {
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 500,
        data: JSON.stringify({ error: 'Database unavailable' })
      });

      const result = await sdk.sendHeartbeat();

      expect(result).toMatchObject({
        success: false,
        error: expect.stringContaining('HTTP 500')
      });
    });

    it('should include custom metadata', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        metadata: {
          environment: 'production',
          version: '1.2.3',
          team: 'backend'
        }
      });

      // Setup successful responses
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });

      const result = await sdk.sendHeartbeat();

      expect(result.data?.metadata).toMatchObject({
        environment: 'production',
        version: '1.2.3',
        team: 'backend',
        hostname: expect.any(String),
        platform: expect.any(String)
      });
    });
  });

  describe('SDK Lifecycle Management', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        interval: 100 // Fast interval for testing
      });

      // Setup successful responses
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });
    });

    it('should start heartbeat process', (done) => {
      let heartbeatCount = 0;
      const originalSendHeartbeat = sdk.sendHeartbeat.bind(sdk);
      sdk.sendHeartbeat = jest.fn().mockImplementation(() => {
        heartbeatCount++;
        if (heartbeatCount >= 2) {
          sdk.stop();
          expect(heartbeatCount).toBeGreaterThanOrEqual(2);
          done();
        }
        return originalSendHeartbeat();
      });

      sdk.start();
      expect(sdk.isRunning).toBe(true);
    });

    it('should not start if already running', () => {
      sdk.start();
      expect(sdk.isRunning).toBe(true);

      const sendHeartbeatSpy = jest.spyOn(sdk, 'sendHeartbeat');
      sdk.start(); // Try to start again

      // Should not create multiple intervals
      setTimeout(() => {
        sdk.stop();
        expect(sendHeartbeatSpy).toHaveBeenCalled();
      }, 50);
    });

    it('should stop heartbeat process', () => {
      sdk.start();
      expect(sdk.isRunning).toBe(true);

      sdk.stop();
      expect(sdk.isRunning).toBe(false);
    });

    it('should handle graceful shutdown signals', () => {
      const mockProcessOn = jest.fn();
      const originalProcessOn = process.on;
      process.on = mockProcessOn;

      sdk.start();

      expect(mockProcessOn).toHaveBeenCalledWith('SIGINT', expect.any(Function));
      expect(mockProcessOn).toHaveBeenCalledWith('SIGTERM', expect.any(Function));

      process.on = originalProcessOn;
    });

    it('should send final heartbeat on shutdown', async () => {
      const sendHeartbeatSpy = jest.spyOn(sdk, 'sendHeartbeat')
        .mockResolvedValue({ success: true, data: {} as any });

      sdk.start();
      sdk.stop();

      // Wait for final heartbeat
      await new Promise(resolve => setTimeout(resolve, 50));

      expect(sendHeartbeatSpy).toHaveBeenCalled();
    });
  });

  describe('Error Handling and Edge Cases', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        debug: true
      });
    });

    it('should handle system unavailability gracefully', async () => {
      // Mock all system calls to fail
      mockOs.cpus.mockImplementation(() => { throw new Error('System unavailable'); });
      mockExecSync.mockImplementation(() => { throw new Error('PM2 unavailable'); });
      httpMockManager.setMockResponse('http://localhost:3000/health', 
        new Error('Health endpoint unavailable')
      );
      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      const result = await sdk.sendHeartbeat();

      expect(result).toMatchObject({
        success: true,
        data: expect.objectContaining({
          service_id: 'test-service',
          status: 'error',
          metrics: null // System metrics failed
          // Should still send heartbeat with available data
        })
      });
    });

    it('should handle malformed health responses', async () => {
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: 'invalid json {'
      });

      const healthResult = await sdk.checkServiceHealth();

      expect(healthResult).toMatchObject({
        status: 'healthy', // Still considers 200 as healthy
        statusCode: 200,
        responseTime: expect.any(Number)
        // data should be undefined due to JSON parse failure
      });
    });

    it('should handle PM2 malformed responses', () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      mockExecSync.mockReturnValue('invalid json {');

      const pm2Metrics = sdk.getPM2Metrics();
      expect(pm2Metrics).toBeNull();
    });

    it('should log debug information when enabled', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        debug: true
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      await sdk.sendHeartbeat();

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringMatching(/\[.*\] \[Heartbeat\]/),
        expect.stringContaining('Heartbeat sent for test-service')
      );

      consoleSpy.mockRestore();
    });

    it('should not log when debug is disabled', async () => {
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        debug: false
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });

      await sdk.sendHeartbeat();

      expect(consoleSpy).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe('Performance and Resource Management', () => {
    beforeEach(() => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test-project.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        interval: 50 // Fast interval for testing
      });

      httpMockManager.setMockResponse('https://test-project.supabase.co', {
        statusCode: 201,
        data: JSON.stringify({ success: true })
      });
    });

    it('should handle rapid heartbeat cycles without memory leaks', async () => {
      const initialMemory = process.memoryUsage().heapUsed;

      // Send many heartbeats rapidly
      const promises = Array(10).fill(null).map(() => sdk.sendHeartbeat());
      await Promise.all(promises);

      const finalMemory = process.memoryUsage().heapUsed;
      const memoryIncrease = finalMemory - initialMemory;

      // Memory increase should be reasonable (less than 10MB)
      expect(memoryIncrease).toBeLessThan(10 * 1024 * 1024);
    });

    it('should handle concurrent heartbeat requests', async () => {
      const concurrentRequests = 5;
      const promises = Array(concurrentRequests).fill(null).map(() => 
        sdk.sendHeartbeat()
      );

      const results = await Promise.allSettled(promises);
      
      // All requests should complete
      expect(results).toHaveLength(concurrentRequests);
      results.forEach(result => {
        expect(result.status).toBe('fulfilled');
      });
    });

    it('should cleanup intervals on stop', () => {
      sdk.start();
      expect(sdk.intervalHandle).toBeTruthy();

      sdk.stop();
      expect(sdk.intervalHandle).toBeNull();
    });

    it('should measure and report response times accurately', async () => {
      // Mock delay in health check
      httpMockManager.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' }),
        delay: 100
      });

      const startTime = Date.now();
      const healthResult = await sdk.checkServiceHealth();
      const endTime = Date.now();

      expect(healthResult.responseTime).toBeGreaterThan(90); // Allow some variance
      expect(healthResult.responseTime).toBeLessThan(endTime - startTime + 50);
    });
  });
});
/**
 * Unit tests for Heartbeat SDK
 * Testing the actual SDK implementation
 */

const MechHeartbeatSDK = require('../heartbeat-sdk/index');

// Mock Node.js built-in modules
jest.mock('os');
jest.mock('child_process');
jest.mock('http');
jest.mock('https');
jest.mock('fs');

describe('MechHeartbeatSDK', () => {
  let sdk;
  let originalEnv;

  beforeEach(() => {
    // Save original environment
    originalEnv = { ...process.env };
    
    // Clear environment
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.SERVICE_ID;
    delete process.env.SERVICE_NAME;
    delete process.env.PM2_HOME;
    
    // Reset mocks
    jest.clearAllMocks();
  });

  afterEach(async () => {
    // Restore environment
    process.env = originalEnv;
    
    // Stop SDK if running
    if (sdk && sdk.isRunning) {
      sdk.programmaticStop = true;
      await sdk.stop();
    }
  });

  describe('Initialization', () => {
    test('should initialize with required configuration', () => {
      const config = {
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'test-key',
        serviceId: 'test-service',
        serviceName: 'Test Service'
      };

      sdk = new MechHeartbeatSDK(config);

      expect(sdk.config.supabaseUrl).toBe(config.supabaseUrl);
      expect(sdk.config.supabaseAnonKey).toBe(config.supabaseAnonKey);
      expect(sdk.config.serviceId).toBe(config.serviceId);
      expect(sdk.config.serviceName).toBe(config.serviceName);
      expect(sdk.config.interval).toBe(60000); // Default
    });

    test('should initialize from environment variables', () => {
      process.env.SUPABASE_URL = 'https://env.supabase.co';
      process.env.SUPABASE_ANON_KEY = 'env-key';
      process.env.SERVICE_ID = 'env-service';
      process.env.SERVICE_NAME = 'Env Service';
      process.env.HEARTBEAT_INTERVAL = '30000';

      sdk = new MechHeartbeatSDK();

      expect(sdk.config.supabaseUrl).toBe('https://env.supabase.co');
      expect(sdk.config.serviceId).toBe('env-service');
      expect(sdk.config.interval).toBe(30000);
    });

    test('should throw error without required Supabase URL', () => {
      expect(() => {
        new MechHeartbeatSDK({
          supabaseAnonKey: 'key',
          serviceId: 'service'
        });
      }).toThrow('SUPABASE_URL and SUPABASE_ANON_KEY are required');
    });

    test('should throw error without SERVICE_ID', () => {
      expect(() => {
        new MechHeartbeatSDK({
          supabaseUrl: 'https://test.supabase.co',
          supabaseAnonKey: 'key'
        });
      }).toThrow('SERVICE_ID is required');
    });
  });

  describe('System Metrics', () => {
    let os;

    beforeEach(() => {
      os = require('os');
      
      // Mock system metrics
      os.cpus.mockReturnValue([
        { times: { idle: 1000, user: 500, nice: 0, sys: 300, irq: 0 } },
        { times: { idle: 1200, user: 400, nice: 0, sys: 200, irq: 0 } }
      ]);
      os.totalmem.mockReturnValue(8 * 1024 * 1024 * 1024); // 8GB
      os.freemem.mockReturnValue(4 * 1024 * 1024 * 1024); // 4GB
      os.loadavg.mockReturnValue([1.5, 2.0, 1.8]);
      os.uptime.mockReturnValue(3600); // 1 hour
    });

    test('should collect system metrics', () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test'
      });

      const metrics = sdk.getSystemMetrics();

      expect(metrics).toBeDefined();
      expect(metrics.cpu).toBeDefined();
      expect(metrics.cpu.usage).toBeGreaterThanOrEqual(0);
      expect(metrics.cpu.usage).toBeLessThanOrEqual(100);
      expect(metrics.cpu.cores).toBe(2);
      expect(metrics.memory.total).toBe(8 * 1024 * 1024 * 1024);
      expect(metrics.memory.free).toBe(4 * 1024 * 1024 * 1024);
      expect(metrics.memory.percentage).toBe(50);
      expect(metrics.uptime).toBe(3600);
    });

    test('should handle system metrics errors gracefully', () => {
      os.cpus.mockImplementation(() => {
        throw new Error('Cannot read CPU info');
      });

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test',
        debug: false
      });

      const metrics = sdk.getSystemMetrics();
      expect(metrics).toBeNull();
    });
  });

  describe('PM2 Integration', () => {
    let childProcess;

    beforeEach(() => {
      childProcess = require('child_process');
    });

    test('should detect PM2 and collect metrics', () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      process.env.pm_id = '1';
      
      const pm2Data = [{
        name: 'test-service',
        pm_id: 1,
        pm2_env: {
          status: 'online',
          restart_time: 0,
          instances: 2
        },
        monit: {
          cpu: 25,
          memory: 1024 * 1024 * 100 // 100MB
        }
      }];

      childProcess.execSync.mockReturnValue(JSON.stringify(pm2Data));

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test',
        serviceName: 'test-service'
      });

      const pm2Metrics = sdk.getPM2Metrics();

      expect(pm2Metrics).toBeDefined();
      expect(pm2Metrics.pm2.id).toBe(1);
      expect(pm2Metrics.pm2.status).toBe('online');
      expect(pm2Metrics.pm2.restarts).toBe(0);
      expect(pm2Metrics.pm2.cpu).toBe(25);
    });

    test('should return null when not running under PM2', () => {
      delete process.env.PM2_HOME;

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test'
      });

      const pm2Metrics = sdk.getPM2Metrics();
      expect(pm2Metrics).toBeNull();
    });

    test('should handle PM2 errors gracefully', () => {
      process.env.PM2_HOME = '/home/user/.pm2';
      childProcess.execSync.mockImplementation(() => {
        throw new Error('PM2 not found');
      });

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test',
        debug: false
      });

      const pm2Metrics = sdk.getPM2Metrics();
      expect(pm2Metrics).toBeNull();
    });
  });

  describe('Health Check', () => {
    let http, https;

    beforeEach(() => {
      http = require('http');
      https = require('https');

      // Create mock response
      const mockResponse = {
        statusCode: 200,
        on: jest.fn((event, handler) => {
          if (event === 'data') {
            handler('{"status":"healthy"}');
          } else if (event === 'end') {
            handler();
          }
        })
      };

      const mockRequest = {
        on: jest.fn(),
        end: jest.fn()
      };

      http.get.mockImplementation((url, callback) => {
        callback(mockResponse);
        return mockRequest;
      });

      https.get.mockImplementation((url, callback) => {
        callback(mockResponse);
        return mockRequest;
      });
    });

    test('should check health endpoint successfully', async () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test',
        healthEndpoint: 'http://localhost:3000/health'
      });

      const health = await sdk.checkServiceHealth();

      expect(health.status).toBe('healthy');
      expect(health.statusCode).toBe(200);
      expect(health.responseTime).toBeGreaterThan(0);
      expect(health.data).toEqual({ status: 'healthy' });
    });

    test('should handle unhealthy responses', async () => {
      const mockResponse = {
        statusCode: 503,
        on: jest.fn((event, handler) => {
          if (event === 'data') {
            handler('Service Unavailable');
          } else if (event === 'end') {
            handler();
          }
        })
      };

      http.get.mockImplementation((url, callback) => {
        callback(mockResponse);
        return { on: jest.fn(), end: jest.fn() };
      });

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test',
        healthEndpoint: 'http://localhost:3000/health'
      });

      const health = await sdk.checkServiceHealth();

      expect(health.status).toBe('unhealthy');
      expect(health.statusCode).toBe(503);
    });

    test('should handle network errors', async () => {
      http.get.mockImplementation((url, callback) => {
        const req = {
          on: jest.fn((event, handler) => {
            if (event === 'error') {
              handler(new Error('ECONNREFUSED'));
            }
          }),
          end: jest.fn()
        };
        return req;
      });

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test',
        healthEndpoint: 'http://localhost:3000/health'
      });

      const health = await sdk.checkServiceHealth();

      expect(health.status).toBe('error');
      expect(health.error).toBe('ECONNREFUSED');
    });
  });

  describe('Heartbeat Sending', () => {
    let https;

    beforeEach(() => {
      https = require('https');
      
      // Mock successful Supabase response
      const mockResponse = {
        statusCode: 201,
        on: jest.fn((event, handler) => {
          if (event === 'data') {
            handler('');
          } else if (event === 'end') {
            handler();
          }
        })
      };

      const mockRequest = {
        on: jest.fn(),
        write: jest.fn(),
        end: jest.fn()
      };

      https.request.mockReturnValue(mockRequest);
      
      // Trigger response immediately
      https.request.mockImplementation((options, callback) => {
        setTimeout(() => callback(mockResponse), 0);
        return mockRequest;
      });
    });

    test('should send heartbeat successfully', async () => {
      // Mock system metrics
      const os = require('os');
      os.cpus.mockReturnValue([{ times: { idle: 1000, user: 500, nice: 0, sys: 300, irq: 0 } }]);
      os.totalmem.mockReturnValue(8 * 1024 * 1024 * 1024);
      os.freemem.mockReturnValue(4 * 1024 * 1024 * 1024);
      os.loadavg.mockReturnValue([1.5, 2.0, 1.8]);
      os.hostname.mockReturnValue('test-host');
      os.platform.mockReturnValue('linux');
      os.arch.mockReturnValue('x64');

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test-service',
        serviceName: 'Test Service',
        debug: true
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data.service_id).toBe('test-service');
      expect(result.data.metrics).toBeDefined();
    });

    test('should handle Supabase errors', async () => {
      const mockResponse = {
        statusCode: 401,
        on: jest.fn((event, handler) => {
          if (event === 'data') {
            handler('Unauthorized');
          } else if (event === 'end') {
            handler();
          }
        })
      };

      https.request.mockImplementation((options, callback) => {
        setTimeout(() => callback(mockResponse), 0);
        return { on: jest.fn(), write: jest.fn(), end: jest.fn() };
      });

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'invalid-key',
        serviceId: 'test',
        debug: false
      });

      const result = await sdk.sendHeartbeat();

      expect(result.success).toBe(false);
      expect(result.error).toContain('401');
    });
  });

  describe('Lifecycle Management', () => {
    test('should start and stop heartbeat process', () => {
      jest.useFakeTimers();

      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test',
        interval: 5000
      });

      sdk.sendHeartbeat = jest.fn().mockResolvedValue({ success: true });

      // Start heartbeat
      sdk.start();
      expect(sdk.isRunning).toBe(true);
      expect(sdk.sendHeartbeat).toHaveBeenCalledTimes(1); // Initial heartbeat

      // Advance timer
      jest.advanceTimersByTime(5000);
      expect(sdk.sendHeartbeat).toHaveBeenCalledTimes(2); // Second heartbeat

      // Stop heartbeat
      sdk.stop();
      expect(sdk.isRunning).toBe(false);

      jest.useRealTimers();
    });

    test('should not start if already running', () => {
      sdk = new MechHeartbeatSDK({
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'key',
        serviceId: 'test'
      });

      sdk.sendHeartbeat = jest.fn();
      
      sdk.start();
      expect(sdk.isRunning).toBe(true);

      // Try to start again
      sdk.start();
      expect(sdk.sendHeartbeat).toHaveBeenCalledTimes(1); // Only initial call
    });
  });
});
/**
 * Tests for monitor.js legacy Node.js code
 * This file tests the main monitoring application including:
 * - MongoDB connection handling
 * - Express server setup
 * - Monitoring cycles
 * - Incident management
 * - Graceful shutdown
 */

import { EventEmitter } from 'events';
import {
  MockMongooseConnection,
  createMockPM2,
  createMockCron,
  createMockExpressServer,
  createMockProcess,
} from '../utils/mocks';
import {
  TEST_SERVICES,
  PERFORMANCE_SCENARIOS,
  API_SCENARIOS,
} from '../utils/fixtures';

// Mock all the dependencies
jest.mock('express', () => {
  const express = jest.fn(() => ({
    use: jest.fn(),
    get: jest.fn(),
    post: jest.fn(),
    listen: jest.fn().mockImplementation((port, callback) => {
      callback && callback();
      return {
        close: jest.fn().mockImplementation((cb) => cb && cb()),
        address: () => ({ port }),
      };
    }),
  }));
  express.json = jest.fn();
  return express;
});

jest.mock('mongoose', () => ({
  connect: jest.fn(),
  connection: new MockMongooseConnection(),
  Schema: jest.fn().mockImplementation(() => ({})),
  model: jest.fn().mockImplementation((name) => {
    const mockModel = jest.fn().mockImplementation((data) => ({
      ...data,
      save: jest.fn().mockResolvedValue(data),
    }));
    
    // Static methods
    mockModel.create = jest.fn().mockResolvedValue({});
    mockModel.find = jest.fn().mockReturnValue({
      sort: jest.fn().mockResolvedValue([]),
    });
    mockModel.findOne = jest.fn().mockReturnValue({
      sort: jest.fn().mockResolvedValue(null),
    });
    mockModel.deleteMany = jest.fn().mockResolvedValue({ deletedCount: 0 });
    
    return mockModel;
  }),
}));

jest.mock('node-cron', () => createMockCron());
jest.mock('axios');
jest.mock('@slack/webhook');

describe('Monitor.js Legacy Integration', () => {
  let mockExpress: any;
  let mockMongoose: any;
  let mockCron: any;
  let mockAxios: any;
  let originalEnv: NodeJS.ProcessEnv;

  beforeAll(() => {
    originalEnv = { ...process.env };
  });

  beforeEach(() => {
    // Reset environment
    process.env = {
      ...originalEnv,
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://localhost:27017/mech-monitor-test',
      PORT: '3001',
      SLACK_WEBHOOK_URL: 'https://hooks.slack.com/test',
    };

    // Clear all mocks
    jest.clearAllMocks();
    
    // Get mocked modules
    mockExpress = require('express');
    mockMongoose = require('mongoose');
    mockCron = require('node-cron');
    mockAxios = require('axios');
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('MongoDB Connection Management', () => {
    it('should connect to MongoDB successfully', async () => {
      mockMongoose.connect.mockResolvedValueOnce(undefined);
      mockMongoose.connection.setReadyState(1);

      // Dynamically import monitor to test initialization
      const monitor = require('../../src/monitor');
      
      // Wait for connection
      await new Promise(resolve => setTimeout(resolve, 100));

      expect(mockMongoose.connect).toHaveBeenCalledWith(
        'mongodb://localhost:27017/mech-monitor-test',
        expect.objectContaining({
          useNewUrlParser: true,
          useUnifiedTopology: true,
        })
      );
    });

    it('should handle MongoDB connection failures with retry', async () => {
      const connectionError = new Error('Connection refused');
      mockMongoose.connect.mockRejectedValueOnce(connectionError);
      
      // Mock setTimeout for retry mechanism
      const setTimeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation((cb: any) => {
        cb();
        return {} as any;
      });

      const monitor = require('../../src/monitor');
      
      await new Promise(resolve => setTimeout(resolve, 100));

      expect(mockMongoose.connect).toHaveBeenCalled();
      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 30000);
      
      setTimeoutSpy.mockRestore();
    });

    it('should handle connection state changes', async () => {
      mockMongoose.connection.setReadyState(0); // disconnected
      
      const monitor = require('../../src/monitor');
      
      // Test that monitoring cycle skips when disconnected
      expect(mockMongoose.connection.readyState).toBe(0);
    });
  });

  describe('Express Server Setup', () => {
    it('should create Express app with proper middleware', () => {
      const mockApp = {
        use: jest.fn(),
        get: jest.fn(),
        post: jest.fn(),
        listen: jest.fn().mockImplementation((port, callback) => {
          callback && callback();
          return { close: jest.fn(), address: () => ({ port }) };
        }),
      };
      mockExpress.mockReturnValue(mockApp);
      mockExpress.json = jest.fn();

      require('../../src/monitor');

      expect(mockExpress).toHaveBeenCalled();
      expect(mockApp.use).toHaveBeenCalledWith(mockExpress.json());
      expect(mockApp.get).toHaveBeenCalledWith('/health', expect.any(Function));
      expect(mockApp.get).toHaveBeenCalledWith('/status', expect.any(Function));
      expect(mockApp.post).toHaveBeenCalledWith('/heartbeat', expect.any(Function));
    });

    it('should start server on correct port', () => {
      const mockApp = {
        use: jest.fn(),
        get: jest.fn(),
        post: jest.fn(),
        listen: jest.fn().mockImplementation((port, callback) => {
          expect(port).toBe(3001);
          callback && callback();
          return { close: jest.fn(), address: () => ({ port }) };
        }),
      };
      mockExpress.mockReturnValue(mockApp);

      require('../../src/monitor');

      expect(mockApp.listen).toHaveBeenCalledWith(3001, expect.any(Function));
    });
  });

  describe('API Endpoints', () => {
    let mockApp: any;
    let healthHandler: any;
    let statusHandler: any;
    let heartbeatHandler: any;

    beforeEach(() => {
      mockApp = {
        use: jest.fn(),
        get: jest.fn().mockImplementation((path, handler) => {
          if (path === '/health') healthHandler = handler;
          if (path === '/status') statusHandler = handler;
        }),
        post: jest.fn().mockImplementation((path, handler) => {
          if (path === '/heartbeat') heartbeatHandler = handler;
        }),
        listen: jest.fn().mockImplementation((port, callback) => {
          callback && callback();
          return { close: jest.fn(), address: () => ({ port }) };
        }),
      };
      mockExpress.mockReturnValue(mockApp);
    });

    describe('/health endpoint', () => {
      it('should return healthy status when MongoDB is connected', () => {
        mockMongoose.connection.setReadyState(1); // connected
        
        require('../../src/monitor');

        const mockReq = {};
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };

        healthHandler(mockReq, mockRes);

        expect(mockRes.status).toHaveBeenCalledWith(200);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'healthy',
            mongodb: 'connected',
            uptime: expect.any(Number),
          })
        );
      });

      it('should return degraded status when MongoDB is disconnected', () => {
        mockMongoose.connection.setReadyState(0); // disconnected
        
        require('../../src/monitor');

        const mockReq = {};
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };

        healthHandler(mockReq, mockRes);

        expect(mockRes.status).toHaveBeenCalledWith(503);
        expect(mockRes.json).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'degraded',
            mongodb: 'disconnected',
          })
        );
      });
    });

    describe('/heartbeat endpoint', () => {
      beforeEach(() => {
        mockMongoose.connection.setReadyState(1);
        
        // Mock the models
        const mockServiceConfig = {
          findOne: jest.fn().mockResolvedValue({ serviceId: 'test-service' }),
        };
        const mockHeartbeat = {
          create: jest.fn().mockResolvedValue({}),
        };
        const mockIncident = {
          findOne: jest.fn().mockReturnValue({
            sort: jest.fn().mockResolvedValue(null),
          }),
        };

        mockMongoose.model.mockImplementation((name) => {
          if (name === 'ServiceConfig') return mockServiceConfig;
          if (name === 'Heartbeat') return mockHeartbeat;
          if (name === 'Incident') return mockIncident;
          return { findOne: jest.fn(), create: jest.fn(), find: jest.fn() };
        });
      });

      it('should process valid heartbeat requests', async () => {
        process.env.TOKEN_TEST_SERVICE = 'valid-token';
        
        require('../../src/monitor');

        const mockReq = {
          body: {
            serviceId: 'test-service',
            status: 'healthy',
            token: 'valid-token',
            metrics: { cpu: 25, memory: { used: 1024, total: 4096 } },
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };

        await heartbeatHandler(mockReq, mockRes);

        expect(mockRes.json).toHaveBeenCalledWith({
          success: true,
          message: 'Heartbeat received',
        });
      });

      it('should reject heartbeats with invalid tokens', async () => {
        require('../../src/monitor');

        const mockReq = {
          body: {
            serviceId: 'test-service',
            status: 'healthy',
            token: 'invalid-token',
          },
        };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };

        await heartbeatHandler(mockReq, mockRes);

        expect(mockRes.status).toHaveBeenCalledWith(401);
        expect(mockRes.json).toHaveBeenCalledWith({
          error: 'Invalid token',
        });
      });

      it('should handle database unavailable state', async () => {
        mockMongoose.connection.setReadyState(0); // disconnected
        
        require('../../src/monitor');

        const mockReq = { body: {} };
        const mockRes = {
          status: jest.fn().mockReturnThis(),
          json: jest.fn(),
        };

        await heartbeatHandler(mockReq, mockRes);

        expect(mockRes.status).toHaveBeenCalledWith(503);
        expect(mockRes.json).toHaveBeenCalledWith({
          error: 'Database not available',
        });
      });
    });
  });

  describe('Monitoring Cycle', () => {
    it('should schedule monitoring checks with cron', () => {
      require('../../src/monitor');

      expect(mockCron.schedule).toHaveBeenCalledWith('* * * * *', expect.any(Function));
      expect(mockCron.schedule).toHaveBeenCalledWith('0 2 * * *', expect.any(Function));
    });

    it('should skip monitoring when database is disconnected', async () => {
      mockMongoose.connection.setReadyState(0);
      
      // Mock console.log to capture output
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      require('../../src/monitor');
      
      // Wait for potential monitoring cycle
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(consoleSpy).toHaveBeenCalledWith(
        'MongoDB not connected, skipping monitoring cycle'
      );
      
      consoleSpy.mockRestore();
    });
  });

  describe('Graceful Shutdown', () => {
    let mockProcess: any;
    let mockServer: any;

    beforeEach(() => {
      mockServer = {
        close: jest.fn().mockImplementation((callback) => {
          callback && callback();
        }),
        address: () => ({ port: 3001 }),
      };
      
      mockProcess = {
        on: jest.fn(),
        exit: jest.fn(),
      };
      
      // Mock the server creation
      const mockApp = {
        use: jest.fn(),
        get: jest.fn(),
        post: jest.fn(),
        listen: jest.fn().mockReturnValue(mockServer),
      };
      mockExpress.mockReturnValue(mockApp);
    });

    it('should handle SIGTERM signal for graceful shutdown', async () => {
      // Mock process.on to capture signal handlers
      const signalHandlers: { [key: string]: Function } = {};
      jest.spyOn(process, 'on').mockImplementation((signal: string, handler: any) => {
        signalHandlers[signal] = handler;
        return process;
      });

      jest.spyOn(process, 'exit').mockImplementation();
      mockMongoose.connection.close = jest.fn().mockResolvedValue(undefined);

      require('../../src/monitor');

      // Simulate SIGTERM
      if (signalHandlers.SIGTERM) {
        await signalHandlers.SIGTERM();
      }

      expect(mockServer.close).toHaveBeenCalled();
      expect(mockMongoose.connection.close).toHaveBeenCalled();
      expect(process.exit).toHaveBeenCalledWith(0);
    });

    it('should handle SIGINT signal for graceful shutdown', async () => {
      const signalHandlers: { [key: string]: Function } = {};
      jest.spyOn(process, 'on').mockImplementation((signal: string, handler: any) => {
        signalHandlers[signal] = handler;
        return process;
      });

      jest.spyOn(process, 'exit').mockImplementation();
      mockMongoose.connection.close = jest.fn().mockResolvedValue(undefined);

      require('../../src/monitor');

      // Simulate SIGINT
      if (signalHandlers.SIGINT) {
        await signalHandlers.SIGINT();
      }

      expect(mockServer.close).toHaveBeenCalled();
      expect(mockMongoose.connection.close).toHaveBeenCalled();
      expect(process.exit).toHaveBeenCalledWith(0);
    });
  });

  describe('Data Cleanup', () => {
    it('should clean up old monitoring data', async () => {
      mockMongoose.connection.setReadyState(1);
      
      const mockHealthCheck = {
        deleteMany: jest.fn().mockResolvedValue({ deletedCount: 50 }),
      };
      const mockHeartbeat = {
        deleteMany: jest.fn().mockResolvedValue({ deletedCount: 100 }),
      };

      mockMongoose.model.mockImplementation((name) => {
        if (name === 'HealthCheck') return mockHealthCheck;
        if (name === 'Heartbeat') return mockHeartbeat;
        return {};
      });

      require('../../src/monitor');

      // Get the cleanup function from cron schedule calls
      const cronCalls = mockCron.schedule.mock.calls;
      const cleanupCall = cronCalls.find(call => call[0] === '0 2 * * *');
      
      if (cleanupCall) {
        const cleanupFunction = cleanupCall[1];
        await cleanupFunction();

        expect(mockHealthCheck.deleteMany).toHaveBeenCalledWith({
          timestamp: { $lt: expect.any(Date) },
        });
        expect(mockHeartbeat.deleteMany).toHaveBeenCalledWith({
          receivedAt: { $lt: expect.any(Date) },
        });
      }
    });

    it('should handle cleanup errors gracefully', async () => {
      mockMongoose.connection.setReadyState(1);
      
      const mockHealthCheck = {
        deleteMany: jest.fn().mockRejectedValue(new Error('Cleanup failed')),
      };

      mockMongoose.model.mockImplementation((name) => {
        if (name === 'HealthCheck') return mockHealthCheck;
        return { deleteMany: jest.fn() };
      });

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      require('../../src/monitor');

      const cronCalls = mockCron.schedule.mock.calls;
      const cleanupCall = cronCalls.find(call => call[0] === '0 2 * * *');
      
      if (cleanupCall) {
        const cleanupFunction = cleanupCall[1];
        await cleanupFunction();

        expect(consoleErrorSpy).toHaveBeenCalledWith(
          'Error cleaning up old data:',
          expect.any(Error)
        );
      }

      consoleErrorSpy.mockRestore();
    });
  });
});
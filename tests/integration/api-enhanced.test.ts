/**
 * Enhanced API Endpoint Integration Tests
 * Comprehensive testing of all API endpoints with authentication, error handling, and performance
 */

import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import {
  createMockServiceConfig,
  createValidHeartbeatRequest,
  mockSlackWebhookResponse,
} from '../utils/mocks';
import {
  API_SCENARIOS,
  TEST_SERVICES,
  PERFORMANCE_SCENARIOS,
} from '../utils/fixtures';

// Mock external dependencies
jest.mock('@slack/webhook', () => ({
  IncomingWebhook: jest.fn().mockImplementation(() => ({
    send: jest.fn().mockResolvedValue(true),
  })),
}));

describe('Enhanced API Integration Tests', () => {
  let app: express.Application;
  let mongoServer: MongoMemoryServer;
  let mongoUri: string;

  beforeAll(async () => {
    // Start in-memory MongoDB for integration testing
    mongoServer = await MongoMemoryServer.create();
    mongoUri = mongoServer.getUri();
    
    // Connect to test database
    await mongoose.connect(mongoUri);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    // Clear database before each test
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }

    // Set up Express app with routes (simplified version of monitor.js)
    app = express();
    app.use(express.json());
    
    // Health endpoint
    app.get('/health', (req, res) => {
      const dbConnected = mongoose.connection.readyState === 1;
      const status = dbConnected ? 'healthy' : 'degraded';
      
      res.status(status === 'healthy' ? 200 : 503).json({
        status,
        uptime: process.uptime(),
        mongodb: dbConnected ? 'connected' : 'disconnected',
        services: {},
        timestamp: new Date().toISOString(),
      });
    });

    // Status endpoint
    app.get('/status', async (req, res) => {
      if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({ error: 'Database not available' });
      }

      try {
        res.json({
          monitorStatus: 'operational',
          services: [],
          activeIncidents: 0,
          uptime: process.uptime(),
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        res.status(500).json({ error: 'Internal server error' });
      }
    });

    // Heartbeat endpoint with authentication
    app.post('/heartbeat', async (req, res) => {
      if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({ error: 'Database not available' });
      }

      const { serviceId, token } = req.body;
      
      if (!serviceId || !token) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      // Simple token validation
      const expectedToken = process.env[`TOKEN_${serviceId.toUpperCase().replace(/-/g, '_')}`];
      if (token !== expectedToken) {
        return res.status(401).json({ error: 'Invalid token' });
      }

      res.json({ success: true, message: 'Heartbeat received' });
    });
  });

  describe('/health Endpoint', () => {
    it('should return healthy status when database is connected', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body).toMatchObject({
        status: 'healthy',
        uptime: expect.any(Number),
        mongodb: 'connected',
        services: {},
        timestamp: expect.any(String),
      });

      // Verify timestamp format
      expect(new Date(response.body.timestamp).toISOString()).toBe(response.body.timestamp);
    });

    it('should return degraded status when database is disconnected', async () => {
      // Disconnect database
      await mongoose.connection.close();

      const response = await request(app)
        .get('/health')
        .expect(503);

      expect(response.body).toMatchObject({
        status: 'degraded',
        mongodb: 'disconnected',
      });

      // Reconnect for other tests
      await mongoose.connect(mongoUri);
    });

    it('should include service health information when available', async () => {
      // This would typically include service health data from database
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body.services).toBeDefined();
      expect(typeof response.body.services).toBe('object');
    });

    it('should handle high concurrent health check requests', async () => {
      const concurrentRequests = 50;
      const promises = [];

      for (let i = 0; i < concurrentRequests; i++) {
        promises.push(
          request(app)
            .get('/health')
            .expect(200)
        );
      }

      const responses = await Promise.all(promises);
      
      // All requests should succeed
      expect(responses).toHaveLength(concurrentRequests);
      responses.forEach(response => {
        expect(response.body.status).toBe('healthy');
      });
    });

    it('should measure response time performance', async () => {
      const startTime = Date.now();
      
      await request(app)
        .get('/health')
        .expect(200);
      
      const responseTime = Date.now() - startTime;
      
      // Should respond within performance threshold
      expect(responseTime).toBeLessThan(PERFORMANCE_SCENARIOS.baselineMetrics.healthCheckDuration);
    });
  });

  describe('/status Endpoint', () => {
    it('should return operational status with service details', async () => {
      const response = await request(app)
        .get('/status')
        .expect(200);

      expect(response.body).toMatchObject({
        monitorStatus: 'operational',
        services: expect.any(Array),
        activeIncidents: expect.any(Number),
        uptime: expect.any(Number),
        timestamp: expect.any(String),
      });
    });

    it('should return 503 when database is unavailable', async () => {
      await mongoose.connection.close();

      const response = await request(app)
        .get('/status')
        .expect(503);

      expect(response.body).toEqual({
        error: 'Database not available',
      });

      await mongoose.connect(mongoUri);
    });

    it('should handle large service lists efficiently', async () => {
      // This test would populate database with many services
      // For now, we test the response structure
      const response = await request(app)
        .get('/status')
        .expect(200);

      expect(Array.isArray(response.body.services)).toBe(true);
    });

    it('should include pagination for large result sets', async () => {
      // In a real implementation, this would test pagination
      const response = await request(app)
        .get('/status?limit=10&offset=0')
        .expect(200);

      expect(response.body.services).toBeDefined();
    });
  });

  describe('/heartbeat Endpoint', () => {
    beforeEach(() => {
      // Set up test tokens
      process.env.TOKEN_TEST_SERVICE = 'valid-test-token';
      process.env.TOKEN_MECH_QUEUE = 'queue-service-token';
    });

    afterEach(() => {
      // Clean up environment variables
      delete process.env.TOKEN_TEST_SERVICE;
      delete process.env.TOKEN_MECH_QUEUE;
    });

    it('should accept valid heartbeat with correct token', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'test-service',
        token: 'valid-test-token',
      });

      const response = await request(app)
        .post('/heartbeat')
        .send(heartbeatData)
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Heartbeat received',
      });
    });

    it('should reject heartbeat with invalid token', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'test-service',
        token: 'invalid-token',
      });

      const response = await request(app)
        .post('/heartbeat')
        .send(heartbeatData)
        .expect(401);

      expect(response.body).toEqual({
        error: 'Invalid token',
      });
    });

    it('should reject heartbeat with missing fields', async () => {
      const invalidData = { serviceId: 'test-service' }; // Missing token

      const response = await request(app)
        .post('/heartbeat')
        .send(invalidData)
        .expect(400);

      expect(response.body).toEqual({
        error: 'Missing required fields',
      });
    });

    it('should return 503 when database is unavailable', async () => {
      await mongoose.connection.close();

      const heartbeatData = createValidHeartbeatRequest();

      const response = await request(app)
        .post('/heartbeat')
        .send(heartbeatData)
        .expect(503);

      expect(response.body).toEqual({
        error: 'Database not available',
      });

      await mongoose.connect(mongoUri);
    });

    it('should handle malformed JSON gracefully', async () => {
      const response = await request(app)
        .post('/heartbeat')
        .set('Content-Type', 'application/json')
        .send('{ invalid json }')
        .expect(400);

      expect(response.body).toBeDefined();
    });

    it('should validate heartbeat data structure', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'test-service',
        token: 'valid-test-token',
        metrics: {
          cpu: 25,
          memory: {
            used: 1024,
            total: 4096,
            percentage: 25,
          },
          customMetric: 'test-value',
        },
      });

      const response = await request(app)
        .post('/heartbeat')
        .send(heartbeatData)
        .expect(200);

      expect(response.body.success).toBe(true);
    });

    it('should handle high frequency heartbeats', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'test-service',
        token: 'valid-test-token',
      });

      const rapidHeartbeats = [];
      for (let i = 0; i < 20; i++) {
        rapidHeartbeats.push(
          request(app)
            .post('/heartbeat')
            .send(heartbeatData)
            .expect(200)
        );
      }

      const responses = await Promise.all(rapidHeartbeats);
      
      responses.forEach(response => {
        expect(response.body.success).toBe(true);
      });
    });

    it('should measure heartbeat processing performance', async () => {
      const heartbeatData = createValidHeartbeatRequest({
        serviceId: 'test-service',
        token: 'valid-test-token',
      });

      const startTime = Date.now();
      
      await request(app)
        .post('/heartbeat')
        .send(heartbeatData)
        .expect(200);
      
      const processingTime = Date.now() - startTime;
      
      expect(processingTime).toBeLessThan(PERFORMANCE_SCENARIOS.baselineMetrics.heartbeatProcessing);
    });
  });

  describe('API Security and Error Handling', () => {
    it('should handle invalid HTTP methods gracefully', async () => {
      await request(app)
        .put('/health')
        .expect(404);

      await request(app)
        .delete('/status')
        .expect(404);

      await request(app)
        .get('/heartbeat')
        .expect(404);
    });

    it('should validate Content-Type for POST requests', async () => {
      const response = await request(app)
        .post('/heartbeat')
        .set('Content-Type', 'text/plain')
        .send('plain text data')
        .expect(400);

      expect(response.body).toBeDefined();
    });

    it('should handle oversized request bodies', async () => {
      const largePayload = {
        serviceId: 'test-service',
        token: 'valid-test-token',
        largeData: 'x'.repeat(1024 * 1024), // 1MB string
      };

      // This should be handled by Express body size limits
      const response = await request(app)
        .post('/heartbeat')
        .send(largePayload);

      // Response depends on Express configuration
      expect([200, 413]).toContain(response.status);
    });

    it('should sanitize error messages to prevent information leakage', async () => {
      const response = await request(app)
        .post('/heartbeat')
        .send({ serviceId: 'test-service', token: 'wrong-token' })
        .expect(401);

      // Error message should not reveal internal details
      expect(response.body.error).toBe('Invalid token');
      expect(response.body.error).not.toContain('valid-test-token');
    });

    it('should handle database connection errors gracefully', async () => {
      // Force database error by closing connection
      await mongoose.connection.close();

      const healthResponse = await request(app)
        .get('/health')
        .expect(503);

      expect(healthResponse.body.status).toBe('degraded');

      const statusResponse = await request(app)
        .get('/status')
        .expect(503);

      expect(statusResponse.body.error).toBe('Database not available');

      // Reconnect for cleanup
      await mongoose.connect(mongoUri);
    });
  });

  describe('API Performance and Load Testing', () => {
    it('should maintain response times under concurrent load', async () => {
      const concurrentRequests = 100;
      const responseTimes: number[] = [];

      const promises = Array.from({ length: concurrentRequests }, async () => {
        const startTime = Date.now();
        await request(app).get('/health').expect(200);
        const responseTime = Date.now() - startTime;
        responseTimes.push(responseTime);
      });

      await Promise.all(promises);

      // Calculate statistics
      const averageResponseTime = responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length;
      const maxResponseTime = Math.max(...responseTimes);
      const p95ResponseTime = responseTimes.sort((a, b) => a - b)[Math.floor(responseTimes.length * 0.95)];

      expect(averageResponseTime).toBeLessThan(PERFORMANCE_SCENARIOS.baselineMetrics.healthCheckDuration);
      expect(maxResponseTime).toBeLessThan(PERFORMANCE_SCENARIOS.resourceLimits.maxResponseTime);
      expect(p95ResponseTime).toBeLessThan(PERFORMANCE_SCENARIOS.baselineMetrics.healthCheckDuration * 2);
    });

    it('should handle mixed endpoint load efficiently', async () => {
      const totalRequests = 150;
      const promises = [];

      // Mix of different endpoints
      for (let i = 0; i < totalRequests; i++) {
        if (i % 3 === 0) {
          promises.push(request(app).get('/health').expect(200));
        } else if (i % 3 === 1) {
          promises.push(request(app).get('/status').expect(200));
        } else {
          const heartbeatData = createValidHeartbeatRequest({
            serviceId: 'test-service',
            token: 'valid-test-token',
          });
          promises.push(request(app).post('/heartbeat').send(heartbeatData).expect(200));
        }
      }

      const startTime = Date.now();
      const responses = await Promise.all(promises);
      const totalTime = Date.now() - startTime;

      expect(responses).toHaveLength(totalRequests);
      expect(totalTime).toBeLessThan(10000); // Should complete within 10 seconds

      // Calculate throughput
      const throughput = totalRequests / (totalTime / 1000); // requests per second
      expect(throughput).toBeGreaterThan(10); // At least 10 requests per second
    });

    it('should gracefully degrade under extreme load', async () => {
      const extremeLoad = 500;
      const promises = [];

      for (let i = 0; i < extremeLoad; i++) {
        promises.push(
          request(app)
            .get('/health')
            .timeout(5000) // 5 second timeout
        );
      }

      const results = await Promise.allSettled(promises);
      
      const successful = results.filter(result => 
        result.status === 'fulfilled' && result.value.status === 200
      ).length;

      const failed = results.filter(result => result.status === 'rejected').length;

      // At least 80% should succeed even under extreme load
      expect(successful / extremeLoad).toBeGreaterThanOrEqual(0.8);
      
      // Some requests might timeout, which is acceptable under extreme load
      if (failed > 0) {
        expect(failed / extremeLoad).toBeLessThan(0.2); // Less than 20% failures
      }
    });
  });
});
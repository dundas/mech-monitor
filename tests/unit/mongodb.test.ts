import { MongoDBClient } from '../../src/lib/mongodb';
import { 
  createMockEnv,
  createMockMongoResponse,
  createMockMongoErrorResponse,
  mockMongoSuccess,
  mockMongoError,
} from '../utils/mocks';
import {
  createMockServiceConfig,
  createMockHealthCheck,
  createMockHeartbeat,
  createMockHeartbeatTracking,
  createMockIncident,
} from '../utils/mocks';
import { expectMongoCall, getMongoCallBody } from '../utils/helpers';

describe('MongoDBClient', () => {
  let mongodb: MongoDBClient;
  let env: any;

  beforeEach(() => {
    env = createMockEnv();
    mongodb = new MongoDBClient(env);
  });

  describe('constructor', () => {
    it('should initialize with correct configuration', () => {
      expect(mongodb).toBeInstanceOf(MongoDBClient);
    });

    it('should use default values for missing env vars', () => {
      const envWithDefaults = {
        MONGODB_DATA_API_KEY: 'test-key',
        MONGODB_APP_ID: 'test-app',
      };
      const client = new MongoDBClient(envWithDefaults);
      expect(client).toBeInstanceOf(MongoDBClient);
    });
  });

  describe('basic operations', () => {
    describe('insertOne', () => {
      it('should insert a document successfully', async () => {
        const document = { name: 'test', value: 123 };
        mockMongoSuccess([{ ...document, _id: 'test-id' }]);

        const result = await mongodb.insertOne('test_collection', document);

        expect(global.fetch).toHaveBeenCalledWith(
          expect.stringContaining('/action/insertOne'),
          expect.objectContaining({
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'api-key': env.MONGODB_DATA_API_KEY,
            },
            body: JSON.stringify({
              collection: 'test_collection',
              database: env.MONGODB_DATABASE,
              dataSource: env.MONGODB_CLUSTER,
              document,
            }),
          })
        );

        expect(result).toHaveProperty('insertedId', 'test-id');
      });

      it('should handle insertion errors', async () => {
        mockMongoError(500, 'Insert failed');

        await expect(
          mongodb.insertOne('test_collection', { name: 'test' })
        ).rejects.toThrow('MongoDB API error: Insert failed');
      });
    });

    describe('findOne', () => {
      it('should find a document successfully', async () => {
        const document = createMockServiceConfig();
        mockMongoSuccess([document]);

        const result = await mongodb.findOne('service_configs', { serviceId: 'test-service' });

        expectMongoCall('findOne', 'service_configs');
        expect(result).toEqual(document);
      });

      it('should return null when document not found', async () => {
        mockMongoSuccess([]);

        const result = await mongodb.findOne('service_configs', { serviceId: 'nonexistent' });

        expect(result).toBeNull();
      });

      it('should handle find errors', async () => {
        mockMongoError(404, 'Collection not found');

        await expect(
          mongodb.findOne('nonexistent_collection', {})
        ).rejects.toThrow('MongoDB API error: Collection not found');
      });
    });

    describe('find', () => {
      it('should find multiple documents with options', async () => {
        const documents = [
          createMockServiceConfig({ serviceId: 'service-1' }),
          createMockServiceConfig({ serviceId: 'service-2' }),
        ];
        mockMongoSuccess(documents);

        const result = await mongodb.find('service_configs', {}, { 
          sort: { createdAt: -1 }, 
          limit: 10 
        });

        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter: {},
          sort: { createdAt: -1 },
          limit: 10,
        });
        expect(result).toEqual(documents);
      });

      it('should find with default parameters', async () => {
        const documents = [createMockServiceConfig()];
        mockMongoSuccess(documents);

        const result = await mongodb.find('service_configs');

        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter: {},
        });
        expect(result).toEqual(documents);
      });
    });

    describe('updateOne', () => {
      it('should update a document successfully', async () => {
        mockMongoSuccess([]);

        const filter = { serviceId: 'test-service' };
        const update = { isActive: false };

        await mongodb.updateOne('service_configs', filter, update, false);

        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter,
          update: { $set: update },
          upsert: false,
        });
      });

      it('should handle upsert option', async () => {
        mockMongoSuccess([]);

        await mongodb.updateOne('service_configs', { serviceId: 'new' }, { name: 'New Service' }, true);

        const body = getMongoCallBody();
        expect(body.upsert).toBe(true);
      });
    });

    describe('deleteOne', () => {
      it('should delete a document successfully', async () => {
        mockMongoSuccess([]);

        await mongodb.deleteOne('test_collection', { _id: 'test-id' });

        expectMongoCall('deleteOne', 'test_collection');
        const body = getMongoCallBody();
        expect(body.filter).toEqual({ _id: 'test-id' });
      });
    });

    describe('aggregate', () => {
      it('should run aggregation pipeline', async () => {
        const pipeline = [
          { $match: { status: 'active' } },
          { $group: { _id: null, count: { $sum: 1 } } },
        ];
        const results = [{ _id: null, count: 5 }];
        mockMongoSuccess(results);

        const result = await mongodb.aggregate('test_collection', pipeline);

        expectMongoCall('aggregate', 'test_collection');
        const body = getMongoCallBody();
        expect(body.pipeline).toEqual(pipeline);
        expect(result).toEqual(results);
      });
    });
  });

  describe('service config methods', () => {
    describe('getServiceConfig', () => {
      it('should retrieve service config by ID', async () => {
        const config = createMockServiceConfig();
        mockMongoSuccess([config]);

        const result = await mongodb.getServiceConfig('test-service');

        expectMongoCall('findOne', 'service_configs');
        expect(result).toEqual(config);
      });

      it('should return null for non-existent service', async () => {
        mockMongoSuccess([]);

        const result = await mongodb.getServiceConfig('nonexistent');

        expect(result).toBeNull();
      });
    });

    describe('getAllServiceConfigs', () => {
      it('should retrieve all active service configs', async () => {
        const configs = [
          createMockServiceConfig({ serviceId: 'service-1', isActive: true }),
          createMockServiceConfig({ serviceId: 'service-2', isActive: true }),
        ];
        mockMongoSuccess(configs);

        const result = await mongodb.getAllServiceConfigs();

        expectMongoCall('find', 'service_configs');
        const body = getMongoCallBody();
        expect(body.filter).toEqual({ isActive: true });
        expect(result).toEqual(configs);
      });
    });

    describe('updateServiceConfig', () => {
      it('should update service config with timestamp', async () => {
        mockMongoSuccess([]);
        const before = new Date();

        const update = { checkInterval: 300 };
        await mongodb.updateServiceConfig('test-service', update);

        const after = new Date();
        const body = getMongoCallBody();
        
        expect(body.filter).toEqual({ serviceId: 'test-service' });
        expect(body.update.$set).toMatchObject(update);
        expect(body.update.$set.updatedAt).toBeInstanceOf(Date);
        expect(body.update.$set.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
        expect(body.update.$set.updatedAt.getTime()).toBeLessThanOrEqual(after.getTime());
        expect(body.upsert).toBe(true);
      });
    });
  });

  describe('health check methods', () => {
    describe('saveHealthCheck', () => {
      it('should save health check with timestamp', async () => {
        mockMongoSuccess([]);
        const healthCheck = createMockHealthCheck();
        const before = new Date();

        await mongodb.saveHealthCheck(healthCheck);

        const after = new Date();
        expectMongoCall('insertOne', 'health_checks');
        const body = getMongoCallBody();
        
        expect(body.document).toMatchObject(healthCheck);
        expect(body.document.timestamp).toBeInstanceOf(Date);
        expect(body.document.timestamp.getTime()).toBeGreaterThanOrEqual(before.getTime());
        expect(body.document.timestamp.getTime()).toBeLessThanOrEqual(after.getTime());
      });
    });

    describe('getRecentHealthChecks', () => {
      it('should retrieve recent health checks with default limit', async () => {
        const healthChecks = [
          createMockHealthCheck({ timestamp: new Date() }),
          createMockHealthCheck({ timestamp: new Date(Date.now() - 60000) }),
        ];
        mockMongoSuccess(healthChecks);

        const result = await mongodb.getRecentHealthChecks('test-service');

        expectMongoCall('find', 'health_checks');
        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter: { serviceId: 'test-service' },
          sort: { timestamp: -1 },
          limit: 10,
        });
        expect(result).toEqual(healthChecks);
      });

      it('should respect custom limit', async () => {
        mockMongoSuccess([]);

        await mongodb.getRecentHealthChecks('test-service', 5);

        const body = getMongoCallBody();
        expect(body.limit).toBe(5);
      });
    });
  });

  describe('heartbeat methods', () => {
    describe('saveHeartbeat', () => {
      it('should save heartbeat without modifying timestamp', async () => {
        mockMongoSuccess([]);
        const heartbeat = createMockHeartbeat();

        await mongodb.saveHeartbeat(heartbeat);

        expectMongoCall('insertOne', 'heartbeats');
        const body = getMongoCallBody();
        expect(body.document).toEqual(heartbeat);
      });
    });

    describe('getLastHeartbeat', () => {
      it('should retrieve the most recent heartbeat', async () => {
        const heartbeat = createMockHeartbeat();
        mockMongoSuccess([heartbeat]);

        const result = await mongodb.getLastHeartbeat('test-service');

        expectMongoCall('find', 'heartbeats');
        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter: { serviceId: 'test-service' },
          sort: { receivedAt: -1 },
          limit: 1,
        });
        expect(result).toEqual(heartbeat);
      });

      it('should return null when no heartbeats exist', async () => {
        mockMongoSuccess([]);

        const result = await mongodb.getLastHeartbeat('test-service');

        expect(result).toBeNull();
      });
    });

    describe('getRecentHeartbeats', () => {
      it('should retrieve recent heartbeats', async () => {
        const heartbeats = [
          createMockHeartbeat({ receivedAt: new Date() }),
          createMockHeartbeat({ receivedAt: new Date(Date.now() - 30000) }),
        ];
        mockMongoSuccess(heartbeats);

        const result = await mongodb.getRecentHeartbeats('test-service', 5);

        expectMongoCall('find', 'heartbeats');
        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter: { serviceId: 'test-service' },
          sort: { receivedAt: -1 },
          limit: 5,
        });
        expect(result).toEqual(heartbeats);
      });
    });
  });

  describe('heartbeat tracking methods', () => {
    describe('updateHeartbeatTracking', () => {
      it('should update heartbeat tracking with upsert', async () => {
        mockMongoSuccess([]);
        const tracking = createMockHeartbeatTracking();

        await mongodb.updateHeartbeatTracking(tracking);

        expectMongoCall('updateOne', 'heartbeat_tracking');
        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter: { serviceId: tracking.serviceId },
          update: { $set: tracking },
          upsert: true,
        });
      });
    });

    describe('getHeartbeatTracking', () => {
      it('should retrieve heartbeat tracking for service', async () => {
        const tracking = createMockHeartbeatTracking();
        mockMongoSuccess([tracking]);

        const result = await mongodb.getHeartbeatTracking('test-service');

        expectMongoCall('findOne', 'heartbeat_tracking');
        expect(result).toEqual(tracking);
      });
    });

    describe('getAllHeartbeatTracking', () => {
      it('should retrieve all heartbeat tracking records', async () => {
        const trackingList = [
          createMockHeartbeatTracking({ serviceId: 'service-1' }),
          createMockHeartbeatTracking({ serviceId: 'service-2' }),
        ];
        mockMongoSuccess(trackingList);

        const result = await mongodb.getAllHeartbeatTracking();

        expectMongoCall('find', 'heartbeat_tracking');
        const body = getMongoCallBody();
        expect(body.filter).toEqual({});
        expect(result).toEqual(trackingList);
      });
    });
  });

  describe('incident methods', () => {
    describe('createIncident', () => {
      it('should create incident with detection timestamp', async () => {
        mockMongoSuccess([]);
        const incident = createMockIncident();
        const before = new Date();

        await mongodb.createIncident(incident);

        const after = new Date();
        expectMongoCall('insertOne', 'incidents');
        const body = getMongoCallBody();
        
        expect(body.document).toMatchObject(incident);
        expect(body.document.detectedAt).toBeInstanceOf(Date);
        expect(body.document.detectedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
        expect(body.document.detectedAt.getTime()).toBeLessThanOrEqual(after.getTime());
      });
    });

    describe('updateIncident', () => {
      it('should update incident by ID', async () => {
        mockMongoSuccess([]);
        const update = { status: 'resolved', resolvedAt: new Date() };

        await mongodb.updateIncident('test-incident-id', update);

        expectMongoCall('updateOne', 'incidents');
        const body = getMongoCallBody();
        expect(body).toMatchObject({
          filter: { _id: { $oid: 'test-incident-id' } },
          update: { $set: update },
        });
      });
    });

    describe('getOpenIncident', () => {
      it('should find open or acknowledged incident for service', async () => {
        const incident = createMockIncident({ status: 'acknowledged' });
        mockMongoSuccess([incident]);

        const result = await mongodb.getOpenIncident('test-service');

        expectMongoCall('findOne', 'incidents');
        const body = getMongoCallBody();
        expect(body.filter).toEqual({
          serviceId: 'test-service',
          status: { $in: ['open', 'acknowledged'] },
        });
        expect(result).toEqual(incident);
      });

      it('should return null when no open incidents exist', async () => {
        mockMongoSuccess([]);

        const result = await mongodb.getOpenIncident('test-service');

        expect(result).toBeNull();
      });
    });

    describe('resolveIncident', () => {
      it('should resolve incident for service', async () => {
        mockMongoSuccess([]);
        const resolution = {
          resolvedBy: 'auto',
          resolutionNotes: 'Service recovered',
        };
        const before = new Date();

        await mongodb.resolveIncident('test-service', resolution);

        const after = new Date();
        expectMongoCall('updateOne', 'incidents');
        const body = getMongoCallBody();
        
        expect(body.filter).toEqual({
          serviceId: 'test-service',
          status: { $ne: 'resolved' },
        });
        expect(body.update.$set).toMatchObject({
          status: 'resolved',
          resolution,
        });
        expect(body.update.$set.resolvedAt).toBeInstanceOf(Date);
        expect(body.update.$set.resolvedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
        expect(body.update.$set.resolvedAt.getTime()).toBeLessThanOrEqual(after.getTime());
      });
    });
  });

  describe('aggregation methods', () => {
    describe('getServiceMetrics', () => {
      it('should calculate service metrics for specified time period', async () => {
        const metrics = {
          _id: null,
          avgResponseTime: 150,
          maxResponseTime: 300,
          minResponseTime: 50,
          totalChecks: 100,
          failedChecks: 5,
        };
        mockMongoSuccess([metrics]);

        const result = await mongodb.getServiceMetrics('test-service', 24);

        expectMongoCall('aggregate', 'health_checks');
        const body = getMongoCallBody();
        const pipeline = body.pipeline;
        
        expect(pipeline).toHaveLength(2);
        expect(pipeline[0].$match).toMatchObject({
          serviceId: 'test-service',
          timestamp: { $gte: expect.any(Date) },
        });
        expect(pipeline[1].$group).toHaveProperty('_id', null);
        expect(pipeline[1].$group).toHaveProperty('avgResponseTime');
        expect(result).toEqual(metrics);
      });

      it('should return null when no metrics found', async () => {
        mockMongoSuccess([]);

        const result = await mongodb.getServiceMetrics('test-service', 24);

        expect(result).toBeNull();
      });

      it('should use default 24 hour period', async () => {
        mockMongoSuccess([{ _id: null, totalChecks: 10 }]);
        const before = new Date(Date.now() - 24 * 60 * 60 * 1000);

        await mongodb.getServiceMetrics('test-service');

        const body = getMongoCallBody();
        const matchStage = body.pipeline[0].$match;
        expect(matchStage.timestamp.$gte.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
      });
    });

    describe('getDashboardMetrics', () => {
      it('should return dashboard metrics', async () => {
        // Mock multiple calls for dashboard metrics
        const services = [createMockServiceConfig()];
        const incidents = [createMockIncident()];
        const resolvedToday = [createMockIncident({ status: 'resolved' })];

        // First call for getAllServiceConfigs
        (global.fetch as jest.Mock)
          .mockResolvedValueOnce(createMockMongoResponse({ documents: services }))
          // Second call for open incidents
          .mockResolvedValueOnce(createMockMongoResponse({ documents: incidents }))
          // Third call for resolved today
          .mockResolvedValueOnce(createMockMongoResponse({ documents: resolvedToday }));

        const result = await mongodb.getDashboardMetrics();

        expect(global.fetch).toHaveBeenCalledTimes(3);
        expect(result).toEqual({
          totalServices: services.length,
          activeIncidents: incidents.length,
          resolvedIncidentsToday: resolvedToday.length,
        });
      });
    });
  });
});
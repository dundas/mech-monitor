import { MongoClient, Db, Collection, ObjectId } from 'mongodb';
import { 
  ServiceConfig, 
  HealthCheck, 
  Heartbeat, 
  HeartbeatTracking, 
  Incident, 
  ReportedIssue 
} from '../types';

export class MongoDBClient {
  private client: MongoClient;
  private db: Db;
  private connectionString: string;
  private databaseName: string;
  private isConnected: boolean = false;

  constructor(connectionString: string, databaseName: string = 'mech-monitor') {
    this.connectionString = connectionString;
    this.databaseName = databaseName;
    this.client = new MongoClient(this.connectionString);
    this.db = this.client.db(this.databaseName);
  }

  async connect(): Promise<void> {
    if (this.isConnected) return;
    
    try {
      await this.client.connect();
      this.isConnected = true;
      console.log('Connected to MongoDB');
    } catch (error) {
      console.error('MongoDB connection failed:', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (!this.isConnected) return;
    
    try {
      await this.client.close();
      this.isConnected = false;
      console.log('Disconnected from MongoDB');
    } catch (error) {
      console.error('MongoDB disconnection failed:', error);
      throw error;
    }
  }

  private getCollection(name: string): Collection {
    return this.db.collection(name);
  }

  async insertOne(collection: string, document: any) {
    await this.connect();
    return this.getCollection(collection).insertOne(document);
  }

  async insertMany(collection: string, documents: any[]) {
    await this.connect();
    return this.getCollection(collection).insertMany(documents);
  }

  async findOne(collection: string, filter: any) {
    await this.connect();
    return this.getCollection(collection).findOne(filter);
  }

  async find(collection: string, filter: any = {}, options: any = {}) {
    await this.connect();
    const cursor = this.getCollection(collection).find(filter, options);
    return cursor.toArray();
  }

  async updateOne(collection: string, filter: any, update: any, upsert = false) {
    await this.connect();
    return this.getCollection(collection).updateOne(filter, { $set: update }, { upsert });
  }

  async updateMany(collection: string, filter: any, update: any) {
    await this.connect();
    return this.getCollection(collection).updateMany(filter, { $set: update });
  }

  async deleteOne(collection: string, filter: any) {
    await this.connect();
    return this.getCollection(collection).deleteOne(filter);
  }

  async deleteMany(collection: string, filter: any) {
    await this.connect();
    return this.getCollection(collection).deleteMany(filter);
  }

  async aggregate(collection: string, pipeline: any[]) {
    await this.connect();
    const cursor = this.getCollection(collection).aggregate(pipeline);
    return cursor.toArray();
  }

  // Service Config Methods
  async getServiceConfig(serviceId: string): Promise<ServiceConfig | null> {
    return this.findOne('service_configs', { serviceId });
  }

  async getAllServiceConfigs(): Promise<ServiceConfig[]> {
    return this.find('service_configs', { isActive: true });
  }

  async updateServiceConfig(serviceId: string, config: Partial<ServiceConfig>) {
    return this.updateOne('service_configs', 
      { serviceId }, 
      { ...config, updatedAt: new Date() },
      true
    );
  }

  // Health Check Methods
  async saveHealthCheck(healthCheck: HealthCheck) {
    return this.insertOne('health_checks', {
      ...healthCheck,
      timestamp: new Date()
    });
  }

  async getRecentHealthChecks(serviceId: string, limit = 10): Promise<HealthCheck[]> {
    return this.find('health_checks', 
      { serviceId },
      { sort: { timestamp: -1 }, limit }
    );
  }

  // Heartbeat Methods
  async saveHeartbeat(heartbeat: Heartbeat) {
    return this.insertOne('heartbeats', heartbeat);
  }

  async getLastHeartbeat(serviceId: string): Promise<Heartbeat | null> {
    const heartbeats = await this.find('heartbeats',
      { serviceId },
      { sort: { receivedAt: -1 }, limit: 1 }
    );
    return heartbeats[0] || null;
  }

  async getRecentHeartbeats(serviceId: string, limit = 10): Promise<Heartbeat[]> {
    return this.find('heartbeats',
      { serviceId },
      { sort: { receivedAt: -1 }, limit }
    );
  }

  // Heartbeat Tracking Methods
  async updateHeartbeatTracking(tracking: HeartbeatTracking) {
    return this.updateOne('heartbeat_tracking',
      { serviceId: tracking.serviceId },
      tracking,
      true
    );
  }

  async getHeartbeatTracking(serviceId: string): Promise<HeartbeatTracking | null> {
    return this.findOne('heartbeat_tracking', { serviceId });
  }

  async getAllHeartbeatTracking(): Promise<HeartbeatTracking[]> {
    return this.find('heartbeat_tracking', {});
  }

  // Incident Methods
  async createIncident(incident: Incident) {
    return this.insertOne('incidents', {
      ...incident,
      detectedAt: new Date()
    });
  }

  async updateIncident(incidentId: string, update: Partial<Incident>) {
    return this.updateOne('incidents',
      { _id: new ObjectId(incidentId) },
      update
    );
  }

  async getOpenIncident(serviceId: string): Promise<Incident | null> {
    return this.findOne('incidents', {
      serviceId,
      status: { $in: ['open', 'acknowledged'] }
    });
  }

  async getRecentIncidents(limit = 20): Promise<Incident[]> {
    return this.find('incidents',
      {},
      { sort: { detectedAt: -1 }, limit }
    );
  }

  async resolveIncident(serviceId: string, resolution: any) {
    return this.updateOne('incidents',
      { serviceId, status: { $ne: 'resolved' } },
      {
        status: 'resolved',
        resolvedAt: new Date(),
        resolution
      }
    );
  }

  // Reported Issue Methods
  async createReportedIssue(issue: ReportedIssue) {
    return this.insertOne('reported_issues', {
      ...issue,
      createdAt: new Date(),
      updatedAt: new Date()
    });
  }

  async updateReportedIssue(issueId: string, update: Partial<ReportedIssue>) {
    return this.updateOne('reported_issues',
      { _id: new ObjectId(issueId) },
      { ...update, updatedAt: new Date() }
    );
  }

  async getReportedIssues(filter: any = {}, limit = 50): Promise<ReportedIssue[]> {
    return this.find('reported_issues',
      filter,
      { sort: { createdAt: -1 }, limit }
    );
  }

  // Aggregation Methods
  async getServiceMetrics(serviceId: string, hours = 24) {
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);
    
    const pipeline = [
      {
        $match: {
          serviceId,
          timestamp: { $gte: since }
        }
      },
      {
        $group: {
          _id: null,
          avgResponseTime: { $avg: '$responseTime' },
          maxResponseTime: { $max: '$responseTime' },
          minResponseTime: { $min: '$responseTime' },
          totalChecks: { $sum: 1 },
          failedChecks: {
            $sum: {
              $cond: [{ $eq: ['$status', 'unhealthy'] }, 1, 0]
            }
          }
        }
      }
    ];

    const results = await this.aggregate('health_checks', pipeline);
    return results[0] || null;
  }

  async getDashboardMetrics() {
    const services = await this.getAllServiceConfigs();
    const incidents = await this.find('incidents', {
      status: { $in: ['open', 'acknowledged'] }
    });
    
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const resolvedToday = await this.find('incidents', {
      status: 'resolved',
      resolvedAt: { $gte: today }
    });

    return {
      totalServices: services.length,
      activeIncidents: incidents.length,
      resolvedIncidentsToday: resolvedToday.length
    };
  }
}
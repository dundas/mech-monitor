import { Redis } from '@upstash/redis/cloudflare';
import { 
  ServiceConfig, 
  HealthCheck, 
  Heartbeat, 
  HeartbeatTracking, 
  Incident, 
  ReportedIssue 
} from '../types';

export class RedisClient {
  private redis: Redis;
  
  constructor(env: any) {
    this.redis = new Redis({
      url: env.UPSTASH_REDIS_URL || 'https://your-redis-url.upstash.io',
      token: env.UPSTASH_REDIS_TOKEN || 'your-redis-token'
    });
  }

  // Service Config Methods
  async getServiceConfig(serviceId: string): Promise<ServiceConfig | null> {
    return await this.redis.hget(`service:${serviceId}`, 'config') as ServiceConfig | null;
  }

  async getAllServiceConfigs(): Promise<ServiceConfig[]> {
    const serviceIds = await this.redis.smembers('services:active');
    const configs = await Promise.all(
      serviceIds.map(id => this.getServiceConfig(id))
    );
    return configs.filter(c => c !== null) as ServiceConfig[];
  }

  async updateServiceConfig(serviceId: string, config: Partial<ServiceConfig>) {
    const existing = await this.getServiceConfig(serviceId);
    const updated = { ...existing, ...config, updatedAt: new Date() };
    await this.redis.hset(`service:${serviceId}`, { config: updated });
    await this.redis.sadd('services:active', serviceId);
    return updated;
  }

  // Health Check Methods
  async saveHealthCheck(healthCheck: HealthCheck) {
    const key = `health:${healthCheck.serviceId}`;
    const timestamp = new Date().getTime();
    
    // Store latest health check
    await this.redis.hset(key, {
      latest: healthCheck,
      lastUpdate: timestamp
    });
    
    // Store in time series (sorted set)
    await this.redis.zadd(`health:history:${healthCheck.serviceId}`, {
      score: timestamp,
      member: JSON.stringify(healthCheck)
    });
    
    // Keep only last 100 entries
    await this.redis.zremrangebyrank(`health:history:${healthCheck.serviceId}`, 0, -101);
  }

  async getRecentHealthChecks(serviceId: string, limit = 10): Promise<HealthCheck[]> {
    const results = await this.redis.zrange(
      `health:history:${serviceId}`, 
      -limit, 
      -1,
      { rev: true }
    );
    return results.map(r => JSON.parse(r as string));
  }

  // Heartbeat Methods
  async saveHeartbeat(heartbeat: Heartbeat) {
    const key = `heartbeat:${heartbeat.serviceId}`;
    const timestamp = new Date().getTime();
    
    // Store latest heartbeat
    await this.redis.hset(key, {
      latest: heartbeat,
      lastUpdate: timestamp
    });
    
    // Store in time series
    await this.redis.zadd(`heartbeat:history:${heartbeat.serviceId}`, {
      score: timestamp,
      member: JSON.stringify(heartbeat)
    });
    
    // Keep only last 100 entries
    await this.redis.zremrangebyrank(`heartbeat:history:${heartbeat.serviceId}`, 0, -101);
    
    // Update heartbeat counter
    await this.redis.hincrby(`heartbeat:stats:${heartbeat.serviceId}`, 'total', 1);
  }

  async getLastHeartbeat(serviceId: string): Promise<Heartbeat | null> {
    const result = await this.redis.hget(`heartbeat:${serviceId}`, 'latest');
    return result as Heartbeat | null;
  }

  async getRecentHeartbeats(serviceId: string, limit = 10): Promise<Heartbeat[]> {
    const results = await this.redis.zrange(
      `heartbeat:history:${serviceId}`, 
      -limit, 
      -1,
      { rev: true }
    );
    return results.map(r => JSON.parse(r as string));
  }

  // Heartbeat Tracking Methods
  async updateHeartbeatTracking(tracking: HeartbeatTracking) {
    await this.redis.hset(`tracking:${tracking.serviceId}`, tracking as any);
  }

  async getHeartbeatTracking(serviceId: string): Promise<HeartbeatTracking | null> {
    const result = await this.redis.hgetall(`tracking:${serviceId}`);
    if (!result || Object.keys(result).length === 0) return null;
    
    // Convert string dates back to Date objects
    return {
      ...result,
      lastHeartbeat: new Date(result.lastHeartbeat as string),
      lastHealthCheck: new Date(result.lastHealthCheck as string),
      statusChangedAt: new Date(result.statusChangedAt as string),
      lastAlert: result.lastAlert ? new Date(result.lastAlert as string) : undefined
    } as any;
  }

  async getAllHeartbeatTracking(): Promise<HeartbeatTracking[]> {
    const serviceIds = await this.redis.smembers('services:active');
    const trackings = await Promise.all(
      serviceIds.map(id => this.getHeartbeatTracking(id))
    );
    return trackings.filter(t => t !== null) as HeartbeatTracking[];
  }

  // Incident Methods
  async createIncident(incident: Incident) {
    const id = `incident:${Date.now()}:${Math.random().toString(36).substr(2, 9)}`;
    await this.redis.hset(id, incident as any);
    
    // Add to service's incident set
    await this.redis.sadd(`incidents:${incident.serviceId}`, id);
    
    // Add to open incidents if applicable
    if (incident.status === 'open' || incident.status === 'acknowledged') {
      await this.redis.sadd(`incidents:open:${incident.serviceId}`, id);
    }
    
    return { ...incident, _id: id };
  }

  async updateIncident(incidentId: string, update: Partial<Incident>) {
    const existing = await this.redis.hgetall(incidentId);
    if (!existing) return null;
    
    const updated = { ...existing, ...update };
    await this.redis.hset(incidentId, updated as any);
    
    // Update open incidents set if status changed
    if (update.status === 'resolved') {
      const serviceId = existing.serviceId;
      await this.redis.srem(`incidents:open:${serviceId}`, incidentId);
    }
    
    return updated;
  }

  async getOpenIncident(serviceId: string): Promise<Incident | null> {
    const incidentIds = await this.redis.smembers(`incidents:open:${serviceId}`);
    if (incidentIds.length === 0) return null;
    
    // Get the most recent open incident
    const incident = await this.redis.hgetall(incidentIds[0]);
    return incident ? { ...incident, _id: incidentIds[0] } as any : null;
  }

  async getRecentIncidents(limit = 20): Promise<Incident[]> {
    // Get all incident keys (this is simplified - in production you'd want better indexing)
    const keys = await this.redis.keys('incident:*');
    const incidents = await Promise.all(
      keys.slice(0, limit).map(async key => {
        const data = await this.redis.hgetall(key);
        return { ...data, _id: key } as any;
      })
    );
    
    // Sort by detectedAt
    return incidents
      .sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime())
      .slice(0, limit);
  }

  async resolveIncident(serviceId: string, resolution: any) {
    const incident = await this.getOpenIncident(serviceId);
    if (!incident || !incident._id) return null;
    
    return this.updateIncident(incident._id, {
      status: 'resolved',
      resolvedAt: new Date(),
      resolution
    });
  }

  // Reported Issue Methods
  async createReportedIssue(issue: ReportedIssue) {
    const id = `issue:${Date.now()}:${Math.random().toString(36).substr(2, 9)}`;
    await this.redis.hset(id, {
      ...issue,
      createdAt: new Date(),
      updatedAt: new Date()
    } as any);
    
    // Add to issues set
    await this.redis.sadd('issues:all', id);
    if (issue.serviceId) {
      await this.redis.sadd(`issues:${issue.serviceId}`, id);
    }
    
    return { ...issue, _id: id };
  }

  async updateReportedIssue(issueId: string, update: Partial<ReportedIssue>) {
    const existing = await this.redis.hgetall(issueId);
    if (!existing) return null;
    
    const updated = {
      ...existing,
      ...update,
      updatedAt: new Date()
    };
    await this.redis.hset(issueId, updated as any);
    return updated;
  }

  async getReportedIssues(filter: any = {}, limit = 50): Promise<ReportedIssue[]> {
    const issueIds = filter.serviceId 
      ? await this.redis.smembers(`issues:${filter.serviceId}`)
      : await this.redis.smembers('issues:all');
    
    const issues = await Promise.all(
      issueIds.slice(0, limit).map(async id => {
        const data = await this.redis.hgetall(id);
        return { ...data, _id: id } as any;
      })
    );
    
    // Apply filters and sort
    return issues
      .filter(issue => {
        if (filter.status && issue.status !== filter.status) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  // Metrics Methods
  async getServiceMetrics(serviceId: string, hours = 24) {
    const healthChecks = await this.getRecentHealthChecks(serviceId, 100);
    const since = Date.now() - (hours * 60 * 60 * 1000);
    
    const recentChecks = healthChecks.filter(
      check => new Date(check.timestamp).getTime() > since
    );
    
    if (recentChecks.length === 0) return null;
    
    const responseTimes = recentChecks.map(c => c.responseTime);
    const failedChecks = recentChecks.filter(c => c.status === 'unhealthy').length;
    
    return {
      avgResponseTime: responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length,
      maxResponseTime: Math.max(...responseTimes),
      minResponseTime: Math.min(...responseTimes),
      totalChecks: recentChecks.length,
      failedChecks,
      successRate: ((recentChecks.length - failedChecks) / recentChecks.length) * 100
    };
  }

  async getDashboardMetrics() {
    const serviceIds = await this.redis.smembers('services:active');
    const openIncidentIds = await this.redis.keys('incidents:open:*');
    
    // Count resolved incidents today
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const allIncidents = await this.getRecentIncidents(100);
    const resolvedToday = allIncidents.filter(
      i => i.status === 'resolved' && 
      i.resolvedAt && 
      new Date(i.resolvedAt).getTime() >= today.getTime()
    );
    
    return {
      totalServices: serviceIds.length,
      activeIncidents: openIncidentIds.length,
      resolvedIncidentsToday: resolvedToday.length
    };
  }

  // Utility method to initialize service configs
  async initializeServices(services: ServiceConfig[]) {
    for (const service of services) {
      await this.updateServiceConfig(service.serviceId, service);
    }
  }
}
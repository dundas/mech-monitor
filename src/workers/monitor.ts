import { Router, json, error, withParams, IRequest } from 'itty-router';
import { MongoDBClient } from '../lib/mongodb';
import { HealthChecker } from '../lib/health-check';
import { HeartbeatProcessor } from '../lib/heartbeat';
import { GitHubIntegration } from '../lib/github';
import { HeartbeatRequest, ReportedIssue } from '../types';
import { getServiceConfig, getActiveServices } from '../config/services';

export interface Env {
  HEARTBEAT_CACHE: KVNamespace;
  STATUS_CACHE: KVNamespace;
  TOKEN_STORE: KVNamespace;
  MONGODB_DATA_API_KEY: string;
  MONGODB_APP_ID: string;
  MONGODB_CLUSTER: string;
  MONGODB_DATABASE: string;
  GITHUB_TOKEN?: string; // Default/fallback token
  ENVIRONMENT: string;
  // Service-specific tokens are accessed dynamically
  [key: string]: any;
}

const router = Router();

// Middleware
router.all('*', withParams);

// Health endpoint for the monitor itself
router.get('/health', () => {
  return new Response(JSON.stringify({
    status: 'healthy',
    service: 'mech-monitor',
    timestamp: new Date().toISOString()
  }), {
    headers: { 'Content-Type': 'application/json' }
  });
});

// Heartbeat receiver endpoint
router.post('/api/heartbeat', async (request: IRequest, env: Env) => {
  try {
    const body = await request.json() as HeartbeatRequest;
    
    const mongodb = new MongoDBClient(env);
    const processor = new HeartbeatProcessor(mongodb, env);
    
    const result = await processor.processHeartbeat(body);
    
    return new Response(JSON.stringify(result), {
      status: result.success ? 200 : 400,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(400, { error: 'Invalid request', message: err.message });
  }
});

// Get service status
router.get('/api/services/:serviceId/status', async (request: IRequest, env: Env) => {
  const { serviceId } = request.params;
  const mongodb = new MongoDBClient(env);
  
  try {
    // Get from cache first
    if (env.STATUS_CACHE) {
      const cached = await env.STATUS_CACHE.get(`status:${serviceId}`);
      if (cached) {
        return new Response(cached, {
          headers: { 
            'Content-Type': 'application/json',
            'X-Cache': 'HIT'
          }
        });
      }
    }
    
    // Get service config
    const service = await mongodb.getServiceConfig(serviceId as string);
    if (!service) {
      return error(404, { error: 'Service not found' });
    }
    
    // Get latest health check
    const healthChecks = await mongodb.getRecentHealthChecks(serviceId as string, 1);
    const lastHealthCheck = healthChecks[0];
    
    // Get heartbeat tracking
    const tracking = await mongodb.getHeartbeatTracking(serviceId as string);
    
    // Get open incidents
    const incident = await mongodb.getOpenIncident(serviceId as string);
    
    // Calculate overall status
    const overallStatus = calculateOverallStatus(
      service.monitoringMode,
      lastHealthCheck?.status,
      tracking?.status
    );
    
    const status = {
      serviceId,
      serviceName: service.serviceName,
      overallStatus,
      healthCheckStatus: lastHealthCheck?.status,
      heartbeatStatus: tracking?.status,
      lastHealthCheck: lastHealthCheck?.timestamp,
      lastHeartbeat: tracking?.lastHeartbeat,
      responseTime: lastHealthCheck?.responseTime,
      uptimePercentage: tracking?.uptimePercentage,
      currentMetrics: tracking?.metadata,
      hasIncident: !!incident,
      incident: incident ? {
        type: incident.incidentType,
        severity: incident.severity,
        detectedAt: incident.detectedAt
      } : null
    };
    
    // Cache the result
    if (env.STATUS_CACHE) {
      await env.STATUS_CACHE.put(
        `status:${serviceId}`,
        JSON.stringify(status),
        { expirationTtl: 30 } // 30 seconds cache
      );
    }
    
    return new Response(JSON.stringify(status), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(500, { error: 'Internal server error', message: err.message });
  }
});

// List all services with their status
router.get('/api/services', async (request: IRequest, env: Env) => {
  const mongodb = new MongoDBClient(env);
  
  try {
    const services = await mongodb.getAllServiceConfigs();
    const statuses = await Promise.all(
      services.map(async (service) => {
        const healthChecks = await mongodb.getRecentHealthChecks(service.serviceId, 1);
        const tracking = await mongodb.getHeartbeatTracking(service.serviceId);
        const incident = await mongodb.getOpenIncident(service.serviceId);
        
        const overallStatus = calculateOverallStatus(
          service.monitoringMode,
          healthChecks[0]?.status,
          tracking?.status
        );
        
        return {
          serviceId: service.serviceId,
          serviceName: service.serviceName,
          monitoringMode: service.monitoringMode,
          overallStatus,
          healthCheckStatus: healthChecks[0]?.status,
          heartbeatStatus: tracking?.status,
          lastHealthCheck: healthChecks[0]?.timestamp,
          lastHeartbeat: tracking?.lastHeartbeat,
          hasIncident: !!incident
        };
      })
    );
    
    return new Response(JSON.stringify(statuses), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(500, { error: 'Internal server error', message: err.message });
  }
});

// Get service health history
router.get('/api/services/:serviceId/history', async (request: IRequest, env: Env) => {
  const { serviceId } = request.params;
  const limit = parseInt(request.query?.limit as string || '50');
  
  const mongodb = new MongoDBClient(env);
  
  try {
    const [healthChecks, heartbeats] = await Promise.all([
      mongodb.getRecentHealthChecks(serviceId as string, limit),
      mongodb.getRecentHeartbeats(serviceId as string, limit)
    ]);
    
    return new Response(JSON.stringify({
      healthChecks,
      heartbeats
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(500, { error: 'Internal server error', message: err.message });
  }
});

// Report an issue manually
router.post('/api/issues', async (request: IRequest, env: Env) => {
  try {
    const body = await request.json() as Partial<ReportedIssue>;
    const mongodb = new MongoDBClient(env);
    
    const issue: ReportedIssue = {
      source: body.source || 'user',
      reporterId: body.reporterId,
      serviceId: body.serviceId,
      title: body.title || 'Untitled Issue',
      description: body.description || '',
      severity: body.severity || 'minor',
      category: body.category || 'general',
      status: 'new',
      createdAt: new Date(),
      updatedAt: new Date(),
      metadata: body.metadata
    };
    
    await mongodb.createReportedIssue(issue);
    
    // Create GitHub issue if severity is major or critical
    if (issue.severity === 'major' || issue.severity === 'critical') {
      const github = new GitHubIntegration(env, mongodb);
      // TODO: Create GitHub issue for reported issue
    }
    
    return new Response(JSON.stringify({
      success: true,
      message: 'Issue reported successfully'
    }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(400, { error: 'Invalid request', message: err.message });
  }
});

// Get reported issues
router.get('/api/issues', async (request: IRequest, env: Env) => {
  const mongodb = new MongoDBClient(env);
  const status = request.query?.status as string;
  const serviceId = request.query?.serviceId as string;
  
  try {
    const filter: any = {};
    if (status) filter.status = status;
    if (serviceId) filter.serviceId = serviceId;
    
    const issues = await mongodb.getReportedIssues(filter);
    
    return new Response(JSON.stringify(issues), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(500, { error: 'Internal server error', message: err.message });
  }
});

// Get incidents
router.get('/api/incidents', async (request: IRequest, env: Env) => {
  const mongodb = new MongoDBClient(env);
  const limit = parseInt(request.query?.limit as string || '20');
  
  try {
    const incidents = await mongodb.getRecentIncidents(limit);
    
    return new Response(JSON.stringify(incidents), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(500, { error: 'Internal server error', message: err.message });
  }
});

// Dashboard data
router.get('/api/dashboard', async (request: IRequest, env: Env) => {
  const mongodb = new MongoDBClient(env);
  
  try {
    const [services, metrics] = await Promise.all([
      mongodb.getAllServiceConfigs(),
      mongodb.getDashboardMetrics()
    ]);
    
    // Calculate service statuses
    let healthyCount = 0;
    let degradedCount = 0;
    let unhealthyCount = 0;
    
    const serviceStatuses = await Promise.all(
      services.map(async (service) => {
        const healthChecks = await mongodb.getRecentHealthChecks(service.serviceId, 1);
        const tracking = await mongodb.getHeartbeatTracking(service.serviceId);
        
        const overallStatus = calculateOverallStatus(
          service.monitoringMode,
          healthChecks[0]?.status,
          tracking?.status
        );
        
        // Count statuses
        if (overallStatus === 'healthy') healthyCount++;
        else if (overallStatus === 'degraded') degradedCount++;
        else if (overallStatus === 'unhealthy') unhealthyCount++;
        
        return {
          serviceId: service.serviceId,
          serviceName: service.serviceName,
          overallStatus,
          lastHealthCheck: healthChecks[0]?.timestamp,
          lastHeartbeat: tracking?.lastHeartbeat
        };
      })
    );
    
    const dashboard = {
      totalServices: services.length,
      healthyServices: healthyCount,
      degradedServices: degradedCount,
      unhealthyServices: unhealthyCount,
      activeIncidents: metrics.activeIncidents,
      resolvedIncidentsToday: metrics.resolvedIncidentsToday,
      services: serviceStatuses
    };
    
    return new Response(JSON.stringify(dashboard), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err: any) {
    return error(500, { error: 'Internal server error', message: err.message });
  }
});

// 404 for unmatched routes
router.all('*', () => error(404, 'Not Found'));

// Helper function to calculate overall status
function calculateOverallStatus(
  mode: string,
  healthCheckStatus?: string,
  heartbeatStatus?: string
): string {
  if (mode === 'hybrid') {
    // Both must be healthy for overall healthy status
    if (healthCheckStatus === 'healthy' && 
        (heartbeatStatus === 'active' || !heartbeatStatus)) {
      return 'healthy';
    }
    // If either is critical, overall is unhealthy
    if (healthCheckStatus === 'unhealthy' || heartbeatStatus === 'missing') {
      return 'unhealthy';
    }
    // Otherwise degraded
    return 'degraded';
  } else if (mode === 'passive') {
    // Only use heartbeat status
    if (!heartbeatStatus || heartbeatStatus === 'active') return 'healthy';
    if (heartbeatStatus === 'delayed') return 'degraded';
    return 'unhealthy';
  } else {
    // Only use active check status
    return healthCheckStatus || 'unknown';
  }
}

// Scheduled handler for cron triggers
async function scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
  const mongodb = new MongoDBClient(env);
  
  // Determine which scheduled task to run based on cron expression
  const cronExpression = event.cron;
  
  if (cronExpression.includes('*/30')) {
    // Every 30 seconds - check for missing heartbeats
    console.log('Running heartbeat timeout check');
    const processor = new HeartbeatProcessor(redis, env);
    await processor.checkMissingHeartbeats();
  } else if (cronExpression.includes('*/3')) {
    // Every 3 minutes - perform health checks
    console.log('Running scheduled health checks');
    const checker = new HealthChecker(redis);
    await checker.performScheduledChecks(env);
  }
}

// Export handlers
export default {
  fetch: router.handle,
  scheduled
};
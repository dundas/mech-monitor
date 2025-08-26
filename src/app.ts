import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { MongoDBClient } from './lib/mongodb';
import { HealthChecker } from './lib/health-check';
import { HeartbeatProcessor } from './lib/heartbeat';
import { SlackIntegration } from './lib/slack';
import { GitHubIntegration } from './lib/github';
import { HeartbeatRequest, ReportedIssue } from './types';
import { getServiceConfig, getActiveServices } from './config/services';
import * as cron from 'node-cron';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Global MongoDB client
let mongoClient: MongoDBClient;

// Initialize MongoDB connection
async function initializeDatabase() {
  const connectionString = process.env.MONGODB_URI;
  const databaseName = process.env.MONGODB_DATABASE || 'mech-monitor';
  
  if (!connectionString) {
    throw new Error('MONGODB_URI environment variable is required');
  }
  
  mongoClient = new MongoDBClient(connectionString, databaseName);
  await mongoClient.connect();
  
  // Initialize service configurations in database
  await initializeServiceConfigs();
}

async function initializeServiceConfigs() {
  const services = getActiveServices();
  for (const service of services) {
    await mongoClient.updateServiceConfig(service.serviceId, {
      ...service,
      createdAt: new Date(),
      updatedAt: new Date()
    });
  }
}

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

// Routes

// Health endpoint for the monitor itself
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'mech-monitor',
    timestamp: new Date().toISOString()
  });
});

// Heartbeat receiver endpoint
app.post('/api/heartbeat', async (req, res) => {
  try {
    const body = req.body as HeartbeatRequest;
    
    const processor = new HeartbeatProcessor(mongoClient);
    
    const result = await processor.processHeartbeat(body);
    
    res.status(result.success ? 200 : 400).json(result);
  } catch (err: any) {
    res.status(400).json({ error: 'Invalid request', message: err.message });
  }
});

// Get service status
app.get('/api/services/:serviceId/status', async (req, res) => {
  const { serviceId } = req.params;
  
  try {
    // Get service config
    const service = await mongoClient.getServiceConfig(serviceId);
    if (!service) {
      return res.status(404).json({ error: 'Service not found' });
    }
    
    // Get latest health check
    const healthChecks = await mongoClient.getRecentHealthChecks(serviceId, 1);
    const lastHealthCheck = healthChecks[0];
    
    // Get heartbeat tracking
    const tracking = await mongoClient.getHeartbeatTracking(serviceId);
    
    // Get open incidents
    const incident = await mongoClient.getOpenIncident(serviceId);
    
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
    
    res.json(status);
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error', message: err.message });
  }
});

// List all services with their status
app.get('/api/services', async (req, res) => {
  try {
    const services = await mongoClient.getAllServiceConfigs();
    const statuses = await Promise.all(
      services.map(async (service) => {
        const healthChecks = await mongoClient.getRecentHealthChecks(service.serviceId, 1);
        const tracking = await mongoClient.getHeartbeatTracking(service.serviceId);
        const incident = await mongoClient.getOpenIncident(service.serviceId);
        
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
    
    res.json(statuses);
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error', message: err.message });
  }
});

// Get service health history
app.get('/api/services/:serviceId/history', async (req, res) => {
  const { serviceId } = req.params;
  const limit = parseInt(req.query.limit as string || '50');
  
  try {
    const [healthChecks, heartbeats] = await Promise.all([
      mongoClient.getRecentHealthChecks(serviceId, limit),
      mongoClient.getRecentHeartbeats(serviceId, limit)
    ]);
    
    res.json({
      healthChecks,
      heartbeats
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error', message: err.message });
  }
});

// Report an issue manually
app.post('/api/issues', async (req, res) => {
  try {
    const body = req.body as Partial<ReportedIssue>;
    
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
    
    await mongoClient.createReportedIssue(issue);
    
    // Create GitHub issue if severity is major or critical
    if (issue.severity === 'major' || issue.severity === 'critical') {
      const github = new GitHubIntegration(process.env, mongoClient);
      // TODO: Create GitHub issue for reported issue
    }
    
    res.json({
      success: true,
      message: 'Issue reported successfully'
    });
  } catch (err: any) {
    res.status(400).json({ error: 'Invalid request', message: err.message });
  }
});

// Get reported issues
app.get('/api/issues', async (req, res) => {
  const status = req.query.status as string;
  const serviceId = req.query.serviceId as string;
  
  try {
    const filter: any = {};
    if (status) filter.status = status;
    if (serviceId) filter.serviceId = serviceId;
    
    const issues = await mongoClient.getReportedIssues(filter);
    
    res.json(issues);
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error', message: err.message });
  }
});

// Get incidents
app.get('/api/incidents', async (req, res) => {
  const limit = parseInt(req.query.limit as string || '20');
  
  try {
    const incidents = await mongoClient.getRecentIncidents(limit);
    
    res.json(incidents);
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error', message: err.message });
  }
});

// Dashboard data
app.get('/api/dashboard', async (req, res) => {
  try {
    const [services, metrics] = await Promise.all([
      mongoClient.getAllServiceConfigs(),
      mongoClient.getDashboardMetrics()
    ]);
    
    // Calculate service statuses
    let healthyCount = 0;
    let degradedCount = 0;
    let unhealthyCount = 0;
    
    const serviceStatuses = await Promise.all(
      services.map(async (service) => {
        const healthChecks = await mongoClient.getRecentHealthChecks(service.serviceId, 1);
        const tracking = await mongoClient.getHeartbeatTracking(service.serviceId);
        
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
    
    res.json(dashboard);
  } catch (err: any) {
    res.status(500).json({ error: 'Internal server error', message: err.message });
  }
});

// 404 for unmatched routes
app.use('*', (req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Scheduled tasks
function initializeScheduledTasks() {
  console.log('Initializing scheduled tasks...');
  
  // Check for missing heartbeats every 30 seconds
  cron.schedule('*/30 * * * * *', async () => {
    try {
      console.log('Running heartbeat timeout check');
      const processor = new HeartbeatProcessor(mongoClient);
      await processor.checkMissingHeartbeats();
    } catch (error) {
      console.error('Error in heartbeat timeout check:', error);
    }
  });

  // Perform health checks every 3 minutes
  cron.schedule('*/3 * * * *', async () => {
    try {
      console.log('Running scheduled health checks');
      const checker = new HealthChecker(mongoClient);
      const slack = new SlackIntegration(process.env, mongoClient);
      await checker.performScheduledChecks(slack);
    } catch (error) {
      console.error('Error in scheduled health checks:', error);
    }
  });
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('Shutting down gracefully...');
  if (mongoClient) {
    await mongoClient.disconnect();
  }
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('Shutting down gracefully...');
  if (mongoClient) {
    await mongoClient.disconnect();
  }
  process.exit(0);
});

// Start the server
async function startServer() {
  try {
    await initializeDatabase();
    initializeScheduledTasks();
    
    app.listen(PORT, () => {
      console.log(`Mech Monitor server running on port ${PORT}`);
      console.log(`Health endpoint: http://localhost:${PORT}/health`);
      console.log(`Dashboard API: http://localhost:${PORT}/api/dashboard`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();

export default app;
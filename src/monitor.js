const express = require('express');
const mongoose = require('mongoose');
const cron = require('node-cron');
const axios = require('axios');
const { IncomingWebhook } = require('@slack/webhook');
require('dotenv').config();

// Express app for health endpoint
const app = express();
app.use(express.json());

// Health status tracking
let serviceHealth = {
  status: 'healthy',
  lastCheck: Date.now(),
  services: {},
  errors: [],
  uptime: process.uptime()
};

// MongoDB connection
let db = null;

async function connectMongoDB() {
  try {
    const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/mech-monitor';
    await mongoose.connect(uri, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    
    db = mongoose.connection;
    console.log('✅ Connected to MongoDB');
    serviceHealth.status = 'healthy';
    return true;
  } catch (error) {
    console.error('❌ MongoDB connection failed:', error.message);
    serviceHealth.status = 'degraded';
    serviceHealth.errors.push({
      timestamp: Date.now(),
      error: 'MongoDB connection failed',
      details: error.message
    });
    
    // Retry connection after 30 seconds
    setTimeout(connectMongoDB, 30000);
    return false;
  }
}

// Schemas
const serviceConfigSchema = new mongoose.Schema({
  serviceId: { type: String, required: true, unique: true },
  serviceName: String,
  healthEndpoint: String,
  isActive: { type: Boolean, default: true },
  checkInterval: { type: Number, default: 60000 },
  checkTimeout: { type: Number, default: 10000 },
  expectedHeartbeatInterval: { type: Number, default: 60 },
  heartbeatTimeout: { type: Number, default: 300 },
  heartbeatEnabled: { type: Boolean, default: false },
  alertThresholds: {
    errorRate: { type: Number, default: 5 },
    responseTime: { type: Number, default: 5000 },
    heartbeatMissCount: { type: Number, default: 3 }
  }
});

const healthCheckSchema = new mongoose.Schema({
  serviceId: String,
  status: { type: String, enum: ['healthy', 'unhealthy', 'degraded', 'unknown'] },
  responseTime: Number,
  statusCode: Number,
  errorMessage: String,
  timestamp: { type: Date, default: Date.now }
});

const heartbeatSchema = new mongoose.Schema({
  serviceId: String,
  status: String,
  timestamp: Date,
  receivedAt: { type: Date, default: Date.now },
  latency: Number,
  metrics: {
    cpu: Number,
    memory: {
      used: Number,
      total: Number,
      percentage: Number
    },
    requests: Number,
    errorRate: Number,
    averageResponseTime: Number
  }
});

const incidentSchema = new mongoose.Schema({
  serviceId: String,
  incidentType: String,
  status: { type: String, enum: ['open', 'acknowledged', 'resolved'] },
  severity: { type: String, enum: ['low', 'medium', 'major', 'critical'] },
  detectedAt: { type: Date, default: Date.now },
  resolvedAt: Date,
  errorDetails: Object
});

// Models
const ServiceConfig = mongoose.model('ServiceConfig', serviceConfigSchema);
const HealthCheck = mongoose.model('HealthCheck', healthCheckSchema);
const Heartbeat = mongoose.model('Heartbeat', heartbeatSchema);
const Incident = mongoose.model('Incident', incidentSchema);

// Slack integration
class SlackNotifier {
  constructor() {
    this.webhook = process.env.SLACK_WEBHOOK_URL ? 
      new IncomingWebhook(process.env.SLACK_WEBHOOK_URL) : null;
  }

  async sendAlert(message) {
    if (!this.webhook) {
      console.log('Slack webhook not configured');
      return;
    }

    try {
      await this.webhook.send(message);
      console.log('Slack notification sent');
    } catch (error) {
      console.error('Failed to send Slack notification:', error);
    }
  }

  formatIncidentAlert(incident, service) {
    const emoji = incident.severity === 'critical' ? '🚨' : 
                  incident.severity === 'major' ? '⚠️' : '📢';
    
    return {
      text: `${emoji} ${service.serviceName} Alert`,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: `${service.serviceName} - ${incident.severity.toUpperCase()} Alert`
          }
        },
        {
          type: 'section',
          fields: [
            {
              type: 'mrkdwn',
              text: `*Service:*\n${service.serviceId}`
            },
            {
              type: 'mrkdwn',
              text: `*Type:*\n${incident.incidentType}`
            },
            {
              type: 'mrkdwn',
              text: `*Status:*\n${incident.status}`
            },
            {
              type: 'mrkdwn',
              text: `*Detected:*\n${new Date(incident.detectedAt).toLocaleString()}`
            }
          ]
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*Error Details:*\n${incident.errorDetails?.message || 'No details available'}`
          }
        }
      ]
    };
  }

  formatResolutionAlert(incident, service) {
    return {
      text: `✅ ${service.serviceName} Recovered`,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: `${service.serviceName} - Service Recovered`
          }
        },
        {
          type: 'section',
          fields: [
            {
              type: 'mrkdwn',
              text: `*Service:*\n${service.serviceId}`
            },
            {
              type: 'mrkdwn',
              text: `*Resolution Time:*\n${new Date(incident.resolvedAt).toLocaleString()}`
            }
          ]
        }
      ]
    };
  }
}

const slack = new SlackNotifier();

// Health check function
async function checkService(service) {
  const startTime = Date.now();
  let healthCheck = {
    serviceId: service.serviceId,
    status: 'unknown',
    responseTime: 0,
    timestamp: new Date()
  };

  try {
    const response = await axios.get(service.healthEndpoint, {
      timeout: service.checkTimeout,
      validateStatus: false
    });

    healthCheck.statusCode = response.status;
    healthCheck.responseTime = Date.now() - startTime;

    if (response.status === 200) {
      healthCheck.status = 'healthy';
    } else if (response.status >= 500) {
      healthCheck.status = 'unhealthy';
    } else {
      healthCheck.status = 'degraded';
    }
  } catch (error) {
    healthCheck.status = 'unhealthy';
    healthCheck.errorMessage = error.message;
    healthCheck.responseTime = Date.now() - startTime;
  }

  // Save health check
  await HealthCheck.create(healthCheck);
  
  // Update service health tracking
  serviceHealth.services[service.serviceId] = {
    status: healthCheck.status,
    lastCheck: Date.now(),
    responseTime: healthCheck.responseTime
  };

  // Check for incidents
  await handleHealthCheckResult(healthCheck, service);

  return healthCheck;
}

// Incident handling
async function handleHealthCheckResult(healthCheck, service) {
  if (healthCheck.status === 'unhealthy') {
    // Check for existing open incident
    const existingIncident = await Incident.findOne({
      serviceId: service.serviceId,
      status: 'open'
    });

    if (!existingIncident) {
      // Create new incident
      const incident = await Incident.create({
        serviceId: service.serviceId,
        incidentType: 'health_check_failure',
        status: 'open',
        severity: 'major',
        errorDetails: {
          message: healthCheck.errorMessage || 'Health check failed',
          statusCode: healthCheck.statusCode
        }
      });

      // Send Slack alert
      await slack.sendAlert(slack.formatIncidentAlert(incident, service));
      console.log(`Created incident for ${service.serviceId}`);
    }
  } else if (healthCheck.status === 'healthy') {
    // Check if there was an open incident to resolve
    const openIncident = await Incident.findOne({
      serviceId: service.serviceId,
      status: 'open'
    });

    if (openIncident) {
      // Resolve the incident
      openIncident.status = 'resolved';
      openIncident.resolvedAt = new Date();
      await openIncident.save();

      // Send resolution alert
      await slack.sendAlert(slack.formatResolutionAlert(openIncident, service));
      console.log(`Resolved incident for ${service.serviceId}`);
    }
  }
}

// Check heartbeat timeouts
async function checkHeartbeatTimeouts() {
  const services = await ServiceConfig.find({
    isActive: true,
    heartbeatEnabled: true
  });

  for (const service of services) {
    const lastHeartbeat = await Heartbeat.findOne({
      serviceId: service.serviceId
    }).sort({ receivedAt: -1 });

    if (lastHeartbeat) {
      const timeSinceLastHeartbeat = Date.now() - lastHeartbeat.receivedAt.getTime();
      const timeoutMs = service.heartbeatTimeout * 1000;

      if (timeSinceLastHeartbeat > timeoutMs) {
        // Check for existing incident
        const existingIncident = await Incident.findOne({
          serviceId: service.serviceId,
          status: 'open',
          incidentType: 'heartbeat_timeout'
        });

        if (!existingIncident) {
          const incident = await Incident.create({
            serviceId: service.serviceId,
            incidentType: 'heartbeat_timeout',
            status: 'open',
            severity: 'critical',
            errorDetails: {
              message: `No heartbeat received for ${Math.floor(timeSinceLastHeartbeat / 1000)} seconds`,
              lastHeartbeat: lastHeartbeat.receivedAt
            }
          });

          await slack.sendAlert(slack.formatIncidentAlert(incident, service));
          console.log(`Created heartbeat timeout incident for ${service.serviceId}`);
        }
      }
    }
  }
}

// Monitoring loop
async function runMonitoringCycle() {
  if (!db || db.readyState !== 1) {
    console.log('MongoDB not connected, skipping monitoring cycle');
    return;
  }

  try {
    console.log('Running monitoring cycle...');
    
    // Get all active services
    const services = await ServiceConfig.find({ isActive: true });
    
    // Check each service
    for (const service of services) {
      if (service.healthEndpoint) {
        await checkService(service);
      }
    }

    // Check heartbeat timeouts
    await checkHeartbeatTimeouts();

    serviceHealth.lastCheck = Date.now();
    console.log(`Monitoring cycle completed. Checked ${services.length} services`);
  } catch (error) {
    console.error('Error in monitoring cycle:', error);
    serviceHealth.errors.push({
      timestamp: Date.now(),
      error: 'Monitoring cycle failed',
      details: error.message
    });
  }
}

// API endpoints
app.get('/health', (req, res) => {
  const dbConnected = db && db.readyState === 1;
  const status = dbConnected ? 'healthy' : 'degraded';
  
  res.status(status === 'healthy' ? 200 : 503).json({
    status,
    uptime: process.uptime(),
    lastCheck: serviceHealth.lastCheck,
    mongodb: dbConnected ? 'connected' : 'disconnected',
    services: serviceHealth.services,
    errors: serviceHealth.errors.slice(-5) // Last 5 errors
  });
});

app.post('/heartbeat', async (req, res) => {
  if (!db || db.readyState !== 1) {
    return res.status(503).json({ error: 'Database not available' });
  }

  try {
    const { serviceId, status, metrics, token } = req.body;

    // Validate service exists
    const service = await ServiceConfig.findOne({ serviceId });
    if (!service) {
      return res.status(404).json({ error: 'Service not found' });
    }

    // Simple token validation (in production, use proper auth)
    const expectedToken = process.env[`TOKEN_${serviceId.toUpperCase().replace(/-/g, '_')}`];
    if (token !== expectedToken) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    // Save heartbeat
    const heartbeat = await Heartbeat.create({
      serviceId,
      status,
      timestamp: new Date(),
      metrics: metrics || {}
    });

    // Check if this resolves a heartbeat timeout incident
    if (status === 'healthy') {
      const openIncident = await Incident.findOne({
        serviceId,
        status: 'open',
        incidentType: 'heartbeat_timeout'
      });

      if (openIncident) {
        openIncident.status = 'resolved';
        openIncident.resolvedAt = new Date();
        await openIncident.save();
        await slack.sendAlert(slack.formatResolutionAlert(openIncident, service));
      }
    }

    res.json({ success: true, message: 'Heartbeat received' });
  } catch (error) {
    console.error('Error processing heartbeat:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/status', async (req, res) => {
  if (!db || db.readyState !== 1) {
    return res.status(503).json({ error: 'Database not available' });
  }

  try {
    const services = await ServiceConfig.find({ isActive: true });
    const incidents = await Incident.find({ status: 'open' });
    
    const serviceStatuses = await Promise.all(
      services.map(async (service) => {
        const lastCheck = await HealthCheck.findOne({ 
          serviceId: service.serviceId 
        }).sort({ timestamp: -1 });
        
        const lastHeartbeat = await Heartbeat.findOne({
          serviceId: service.serviceId
        }).sort({ receivedAt: -1 });

        return {
          serviceId: service.serviceId,
          serviceName: service.serviceName,
          healthStatus: lastCheck?.status || 'unknown',
          lastHealthCheck: lastCheck?.timestamp,
          lastHeartbeat: lastHeartbeat?.receivedAt,
          hasOpenIncidents: incidents.some(i => i.serviceId === service.serviceId)
        };
      })
    );

    res.json({
      monitorStatus: 'operational',
      services: serviceStatuses,
      activeIncidents: incidents.length,
      uptime: process.uptime()
    });
  } catch (error) {
    console.error('Error getting status:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Clean up old data (keep 7 days)
async function cleanupOldData() {
  if (!db || db.readyState !== 1) return;

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  
  try {
    await HealthCheck.deleteMany({ timestamp: { $lt: sevenDaysAgo } });
    await Heartbeat.deleteMany({ receivedAt: { $lt: sevenDaysAgo } });
    console.log('Cleaned up old monitoring data');
  } catch (error) {
    console.error('Error cleaning up old data:', error);
  }
}

// Graceful shutdown
async function gracefulShutdown(signal) {
  console.log(`\n${signal} received. Starting graceful shutdown...`);
  
  // Stop accepting new requests
  server.close(() => {
    console.log('HTTP server closed');
  });

  // Close database connection
  if (db) {
    await mongoose.connection.close();
    console.log('Database connection closed');
  }

  process.exit(0);
}

// Signal handlers
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Start server
const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log(`🚀 Mech Monitor running on port ${PORT}`);
});

// Initialize
async function initialize() {
  // Connect to MongoDB
  await connectMongoDB();
  
  // Schedule monitoring checks every minute
  cron.schedule('* * * * *', runMonitoringCycle);
  console.log('📅 Scheduled monitoring checks every minute');
  
  // Schedule cleanup daily at 2 AM
  cron.schedule('0 2 * * *', cleanupOldData);
  console.log('🧹 Scheduled daily cleanup at 2 AM');
  
  // Run initial check after 5 seconds
  setTimeout(runMonitoringCycle, 5000);
}

// Start the monitor
initialize().catch(console.error);
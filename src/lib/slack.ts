import { Incident, ServiceConfig, HeartbeatTracking, HealthCheck } from '../types';
import { MongoDBClient } from './mongodb';

export class SlackIntegration {
  private env: any;
  private mongodb: MongoDBClient;

  constructor(env: any, mongodb: MongoDBClient) {
    this.env = env;
    this.mongodb = mongodb;
  }

  private getWebhookUrl(service?: ServiceConfig): string | null {
    // Try service-specific webhook first
    if (service?.notifications?.webhookUrl) {
      return service.notifications.webhookUrl;
    }

    // Try service-specific env var
    if (service) {
      const envKey = `WEBHOOK_${service.serviceId.toUpperCase().replace(/-/g, '_')}`;
      const webhook = this.env[envKey];
      if (webhook) return webhook;
    }

    // Fall back to default webhook
    return this.env.NOTIFICATION_WEBHOOK || null;
  }

  async sendIncidentAlert(incident: Incident, service: ServiceConfig): Promise<boolean> {
    const webhookUrl = this.getWebhookUrl(service);
    
    if (!webhookUrl) {
      console.log(`No Slack webhook configured for ${service.serviceId}`);
      return false;
    }

    try {
      // Get additional context
      const [healthChecks, heartbeats, tracking] = await Promise.all([
        this.mongodb.getRecentHealthChecks(service.serviceId, 3),
        this.mongodb.getRecentHeartbeats(service.serviceId, 3),
        this.mongodb.getHeartbeatTracking(service.serviceId)
      ]);

      const message = this.buildIncidentMessage(incident, service, healthChecks, heartbeats, tracking);
      
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      });

      if (!response.ok) {
        console.error(`Slack webhook failed: ${response.status} ${response.statusText}`);
        return false;
      }

      console.log(`Slack alert sent for ${service.serviceId}`);
      return true;

    } catch (error) {
      console.error('Error sending Slack alert:', error);
      return false;
    }
  }

  private buildIncidentMessage(
    incident: Incident,
    service: ServiceConfig,
    healthChecks: HealthCheck[],
    heartbeats: any[],
    tracking: HeartbeatTracking | null
  ): any {
    const color = incident.severity === 'critical' ? 'danger' : 
                  incident.severity === 'major' ? 'warning' : 'warning';
    
    const emoji = incident.severity === 'critical' ? '🚨' : 
                  incident.severity === 'major' ? '⚠️' : '📢';

    const detectionMethod = incident.detectedBy === 'active_check' ? 'Health Check' :
                           incident.detectedBy === 'heartbeat_monitor' ? 'Heartbeat Monitor' :
                           'User Report';

    // Build status summary
    let statusSummary = '';
    if (healthChecks.length > 0) {
      const lastCheck = healthChecks[0];
      statusSummary += `Last health check: ${lastCheck.status} (${lastCheck.responseTime}ms)\n`;
    }
    if (tracking) {
      statusSummary += `Heartbeat status: ${tracking.status}\n`;
      if (tracking.missedHeartbeats > 0) {
        statusSummary += `Missed heartbeats: ${tracking.missedHeartbeats}\n`;
      }
      statusSummary += `Uptime: ${tracking.uptimePercentage?.toFixed(2)}%\n`;
    }

    // Build metrics if available
    let metricsText = '';
    if (heartbeats.length > 0 && heartbeats[0].metrics) {
      const metrics = heartbeats[0].metrics;
      metricsText = `CPU: ${metrics.cpu?.toFixed(1)}% | Memory: ${metrics.memory?.percentage?.toFixed(1)}%`;
      if (metrics.errorRate !== undefined) {
        metricsText += ` | Error Rate: ${metrics.errorRate}%`;
      }
    }

    return {
      text: `${emoji} ${service.serviceName} Alert`,
      attachments: [
        {
          color: color,
          title: `${service.serviceName} is experiencing issues`,
          title_link: `https://monitor.mech.is/services/${service.serviceId}`,
          fields: [
            {
              title: 'Service',
              value: service.serviceId,
              short: true
            },
            {
              title: 'Severity',
              value: incident.severity.toUpperCase(),
              short: true
            },
            {
              title: 'Detection Method',
              value: detectionMethod,
              short: true
            },
            {
              title: 'Incident Type',
              value: this.formatIncidentType(incident.incidentType),
              short: true
            },
            {
              title: 'Status Summary',
              value: statusSummary || 'No status data available',
              short: false
            }
          ],
          footer: 'Mech Monitor',
          footer_icon: 'https://monitor.mech.is/favicon.ico',
          ts: Math.floor(incident.detectedAt.getTime() / 1000)
        }
      ]
    };
  }

  async sendResolutionAlert(incident: Incident, service: ServiceConfig): Promise<boolean> {
    const webhookUrl = this.getWebhookUrl(service);
    
    if (!webhookUrl) {
      console.log(`No Slack webhook configured for ${service.serviceId}`);
      return false;
    }

    try {
      const duration = incident.resolvedAt && incident.detectedAt
        ? this.formatDuration(
            new Date(incident.resolvedAt).getTime() - 
            new Date(incident.detectedAt).getTime()
          )
        : 'Unknown';

      const message = {
        text: `✅ ${service.serviceName} Recovered`,
        attachments: [
          {
            color: 'good',
            title: `${service.serviceName} has recovered`,
            title_link: `https://monitor.mech.is/services/${service.serviceId}`,
            fields: [
              {
                title: 'Service',
                value: service.serviceId,
                short: true
              },
              {
                title: 'Downtime Duration',
                value: duration,
                short: true
              },
              {
                title: 'Resolution',
                value: incident.resolution?.resolvedBy === 'auto' ? 
                  'Automatically resolved' : 'Manually resolved',
                short: false
              }
            ],
            footer: 'Mech Monitor',
            footer_icon: 'https://monitor.mech.is/favicon.ico',
            ts: Math.floor((incident.resolvedAt || new Date()).getTime() / 1000)
          }
        ]
      };

      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      });

      if (!response.ok) {
        console.error(`Slack webhook failed: ${response.status} ${response.statusText}`);
        return false;
      }

      console.log(`Slack resolution alert sent for ${service.serviceId}`);
      return true;

    } catch (error) {
      console.error('Error sending Slack resolution alert:', error);
      return false;
    }
  }

  async sendHeartbeatTimeoutAlert(serviceId: string, missedCount: number): Promise<boolean> {
    const service = await this.mongodb.getServiceConfig(serviceId);
    if (!service) return false;

    const webhookUrl = this.getWebhookUrl(service);
    if (!webhookUrl) return false;

    try {
      const message = {
        text: `⏱️ ${service.serviceName} Heartbeat Timeout`,
        attachments: [
          {
            color: 'warning',
            title: `${service.serviceName} has not sent heartbeats`,
            text: `Service has missed ${missedCount} consecutive heartbeats`,
            fields: [
              {
                title: 'Service',
                value: service.serviceId,
                short: true
              },
              {
                title: 'Expected Interval',
                value: `${service.expectedHeartbeatInterval}s`,
                short: true
              },
              {
                title: 'Timeout Threshold',
                value: `${service.heartbeatTimeout}s`,
                short: true
              },
              {
                title: 'Missed Count',
                value: missedCount.toString(),
                short: true
              }
            ],
            footer: 'Mech Monitor',
            ts: Math.floor(Date.now() / 1000)
          }
        ]
      };

      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      });

      return response.ok;
    } catch (error) {
      console.error('Error sending heartbeat timeout alert:', error);
      return false;
    }
  }

  async sendDailySummary(): Promise<boolean> {
    const webhookUrl = this.env.NOTIFICATION_WEBHOOK;
    if (!webhookUrl) return false;

    try {
      const metrics = await this.mongodb.getDashboardMetrics();
      const services = await this.mongodb.getAllServiceConfigs();
      
      // Get status for each service
      const serviceStatuses = await Promise.all(
        services.map(async (service) => {
          const tracking = await this.mongodb.getHeartbeatTracking(service.serviceId);
          const healthChecks = await this.mongodb.getRecentHealthChecks(service.serviceId, 1);
          return {
            name: service.serviceName,
            status: healthChecks[0]?.status || 'unknown',
            uptime: tracking?.uptimePercentage || 0
          };
        })
      );

      const healthyCount = serviceStatuses.filter(s => s.status === 'healthy').length;
      const unhealthyCount = serviceStatuses.filter(s => s.status === 'unhealthy').length;
      const degradedCount = serviceStatuses.filter(s => s.status === 'degraded').length;

      const message = {
        text: '📊 Daily Monitoring Summary',
        attachments: [
          {
            color: unhealthyCount > 0 ? 'danger' : healthyCount === services.length ? 'good' : 'warning',
            title: 'Service Health Summary',
            fields: [
              {
                title: 'Healthy Services',
                value: `${healthyCount}/${services.length}`,
                short: true
              },
              {
                title: 'Active Incidents',
                value: metrics.activeIncidents.toString(),
                short: true
              },
              {
                title: 'Resolved Today',
                value: metrics.resolvedIncidentsToday.toString(),
                short: true
              },
              {
                title: 'Average Uptime',
                value: `${(serviceStatuses.reduce((sum, s) => sum + s.uptime, 0) / services.length).toFixed(2)}%`,
                short: true
              }
            ],
            footer: 'Mech Monitor Daily Report',
            ts: Math.floor(Date.now() / 1000)
          }
        ]
      };

      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      });

      return response.ok;
    } catch (error) {
      console.error('Error sending daily summary:', error);
      return false;
    }
  }

  private formatIncidentType(type: string): string {
    return type.split('_').map(word => 
      word.charAt(0).toUpperCase() + word.slice(1)
    ).join(' ');
  }

  private formatDuration(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) {
      return `${days}d ${hours % 24}h`;
    } else if (hours > 0) {
      return `${hours}h ${minutes % 60}m`;
    } else if (minutes > 0) {
      return `${minutes}m ${seconds % 60}s`;
    } else {
      return `${seconds}s`;
    }
  }
}
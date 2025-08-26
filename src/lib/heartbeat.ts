import { HeartbeatRequest, Heartbeat, HeartbeatTracking } from '../types';
import { MongoDBClient } from './mongodb';
import { validateHeartbeatToken, getServiceConfig } from '../config/services';

export class HeartbeatProcessor {
  private mongodb: MongoDBClient;

  constructor(mongodb: MongoDBClient) {
    this.mongodb = mongodb;
  }

  async processHeartbeat(request: HeartbeatRequest): Promise<{ success: boolean; message: string }> {
    // Validate token
    if (!validateHeartbeatToken(request.serviceId, request.token)) {
      return { success: false, message: 'Invalid authentication token' };
    }

    // Validate timestamp
    const requestTime = new Date(request.timestamp);
    const now = new Date();
    const latency = now.getTime() - requestTime.getTime();

    // Reject if timestamp is too far in the future (clock skew)
    if (latency < -30000) { // More than 30 seconds in the future
      return { success: false, message: 'Invalid timestamp (future)' };
    }

    // Create heartbeat record
    const heartbeat: Heartbeat = {
      serviceId: request.serviceId,
      status: request.status,
      timestamp: requestTime,
      receivedAt: now,
      latency: Math.max(0, latency),
      metrics: request.metrics,
      version: request.version,
      hostname: request.hostname,
      metadata: request.metadata
    };

    try {
      // Save heartbeat to database
      await this.mongodb.saveHeartbeat(heartbeat);

      // Update heartbeat tracking
      await this.updateHeartbeatTracking(request.serviceId, heartbeat);

      // Check for threshold violations
      await this.checkThresholds(request);

      // Handle unhealthy status
      if (request.status === 'unhealthy') {
        await this.handleUnhealthyHeartbeat(request);
      }

      return { success: true, message: 'Heartbeat received' };
    } catch (error: any) {
      console.error('Error processing heartbeat:', error);
      return { success: false, message: 'Internal error processing heartbeat' };
    }
  }

  private async updateHeartbeatTracking(serviceId: string, heartbeat: Heartbeat) {
    const existing = await this.mongodb.getHeartbeatTracking(serviceId);
    
    const tracking: HeartbeatTracking = {
      serviceId,
      lastHeartbeat: heartbeat.receivedAt,
      lastHealthCheck: existing?.lastHealthCheck || new Date(0),
      missedHeartbeats: 0, // Reset on successful heartbeat
      totalHeartbeats: (existing?.totalHeartbeats || 0) + 1,
      totalMissed: existing?.totalMissed || 0,
      status: 'active',
      statusChangedAt: existing?.status !== 'active' ? new Date() : (existing?.statusChangedAt || new Date()),
      averageLatency: this.calculateAverageLatency(existing?.averageLatency, heartbeat.latency, existing?.totalHeartbeats),
      uptimePercentage: this.calculateUptime(existing, true),
      metadata: {
        lastKnownVersion: heartbeat.version,
        lastKnownHost: heartbeat.hostname,
        recentErrors: []
      }
    };

    await this.mongodb.updateHeartbeatTracking(tracking);
  }

  private calculateAverageLatency(current: number | undefined, newLatency: number, count: number | undefined): number {
    if (!current || !count) return newLatency;
    return ((current * count) + newLatency) / (count + 1);
  }

  private calculateUptime(tracking: HeartbeatTracking | null, successful: boolean): number {
    if (!tracking) return successful ? 100 : 0;
    
    const total = tracking.totalHeartbeats + 1;
    const successful_count = successful ? 
      (tracking.totalHeartbeats - tracking.totalMissed) + 1 : 
      (tracking.totalHeartbeats - tracking.totalMissed);
    
    return (successful_count / total) * 100;
  }

  private async checkThresholds(request: HeartbeatRequest) {
    const config = getServiceConfig(request.serviceId);
    if (!config) return;

    const violations: string[] = [];

    // Check error rate threshold
    if (request.metrics.errorRate !== undefined && 
        request.metrics.errorRate > config.alertThresholds.errorRate) {
      violations.push(`Error rate ${request.metrics.errorRate}% exceeds threshold ${config.alertThresholds.errorRate}%`);
    }

    // Check response time threshold
    if (request.metrics.averageResponseTime !== undefined &&
        request.metrics.averageResponseTime > config.alertThresholds.responseTime) {
      violations.push(`Response time ${request.metrics.averageResponseTime}ms exceeds threshold ${config.alertThresholds.responseTime}ms`);
    }

    // Check memory usage (if over 90%)
    if (request.metrics.memory.percentage > 90) {
      violations.push(`Memory usage critical: ${request.metrics.memory.percentage}%`);
    }

    // Check CPU usage (if over 90%)
    if (request.metrics.cpu > 90) {
      violations.push(`CPU usage critical: ${request.metrics.cpu}%`);
    }

    if (violations.length > 0) {
      await this.createThresholdIncident(request.serviceId, violations);
    }
  }

  private async createThresholdIncident(serviceId: string, violations: string[]) {
    const existingIncident = await this.mongodb.getOpenIncident(serviceId);
    
    if (!existingIncident) {
      const incident = {
        serviceId,
        incidentType: 'heartbeat_timeout' as const,
        status: 'open' as const,
        severity: 'major' as const,
        detectedAt: new Date(),
        detectedBy: 'heartbeat_monitor' as const,
        errorDetails: {
          message: `Threshold violations detected: ${violations.join(', ')}`,
          diagnostics: { violations }
        }
      };

      await this.mongodb.createIncident(incident);
    }
  }

  private async handleUnhealthyHeartbeat(request: HeartbeatRequest) {
    const existingIncident = await this.mongodb.getOpenIncident(request.serviceId);
    
    if (!existingIncident) {
      const incident = {
        serviceId: request.serviceId,
        incidentType: 'heartbeat_timeout' as const,
        status: 'open' as const,
        severity: request.status === 'unhealthy' ? 'critical' as const : 'major' as const,
        detectedAt: new Date(),
        detectedBy: 'heartbeat_monitor' as const,
        errorDetails: {
          message: `Service reported ${request.status} status via heartbeat`,
          diagnostics: {
            metrics: request.metrics,
            metadata: request.metadata
          }
        }
      };

      await this.mongodb.createIncident(incident);
    }
  }

  async checkMissingHeartbeats() {
    const services = await this.mongodb.getAllServiceConfigs();
    const heartbeatServices = services.filter(s => 
      s.isActive && s.heartbeatEnabled
    );

    for (const service of heartbeatServices) {
      await this.checkServiceHeartbeat(service.serviceId);
    }
  }

  private async checkServiceHeartbeat(serviceId: string) {
    const config = getServiceConfig(serviceId);
    if (!config || !config.heartbeatEnabled) return;

    const tracking = await this.mongodb.getHeartbeatTracking(serviceId);
    const now = new Date();

    if (!tracking) {
      // No tracking record means service has never sent a heartbeat
      await this.createMissingHeartbeatIncident(serviceId, 0);
      return;
    }

    const timeSinceLastHeartbeat = now.getTime() - new Date(tracking.lastHeartbeat).getTime();
    const timeoutMs = config.heartbeatTimeout * 1000;

    if (timeSinceLastHeartbeat > timeoutMs) {
      // Heartbeat is missing
      const missedCount = tracking.missedHeartbeats + 1;
      
      // Update tracking
      await this.mongodb.updateHeartbeatTracking({
        ...tracking,
        missedHeartbeats: missedCount,
        totalMissed: tracking.totalMissed + 1,
        status: missedCount >= config.alertThresholds.heartbeatMissCount ? 'missing' : 'delayed',
        statusChangedAt: tracking.status === 'active' ? new Date() : tracking.statusChangedAt,
        uptimePercentage: this.calculateUptime(tracking, false)
      });

      // Create incident if threshold exceeded
      if (missedCount >= config.alertThresholds.heartbeatMissCount) {
        await this.createMissingHeartbeatIncident(serviceId, missedCount);
      }
    }
  }

  private async createMissingHeartbeatIncident(serviceId: string, missedCount: number) {
    const existingIncident = await this.mongodb.getOpenIncident(serviceId);
    
    if (!existingIncident) {
      const tracking = await this.mongodb.getHeartbeatTracking(serviceId);
      const service = await this.mongodb.getServiceConfig(serviceId);
      if (!service) return;
      
      const incident = {
        serviceId,
        incidentType: 'heartbeat_timeout' as const,
        status: 'open' as const,
        severity: 'critical' as const,
        detectedAt: new Date(),
        detectedBy: 'heartbeat_monitor' as const,
        errorDetails: {
          message: `Service has not sent heartbeat for ${missedCount} intervals`,
          missedHeartbeats: missedCount,
          lastHeartbeat: tracking?.lastHeartbeat
        }
      };

      await this.mongodb.createIncident(incident);
      console.log(`Created missing heartbeat incident for ${serviceId}`);
      
      // Send Slack notification
      const { SlackIntegration } = await import('./slack');
      const slack = new SlackIntegration(process.env, this.mongodb);
      await slack.sendIncidentAlert(incident, service);
    }
  }
}
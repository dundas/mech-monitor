import { Octokit } from '@octokit/rest';
import { Incident, ServiceConfig } from '../types';
import { MongoDBClient } from './mongodb';
import { TokenManager } from './token-manager';

export class GitHubIntegration {
  private mongodb: MongoDBClient;
  private tokenManager: TokenManager;
  private env: any;

  constructor(env: any, mongodb: MongoDBClient) {
    this.env = env;
    this.mongodb = mongodb;
    this.tokenManager = new TokenManager(env);
  }

  private async getOctokit(service: ServiceConfig): Promise<Octokit | null> {
    // Get service-specific GitHub token
    const token = await this.tokenManager.getGitHubToken(service.serviceId);
    
    if (!token) {
      console.error(`No GitHub token available for ${service.serviceId}`);
      return null;
    }

    return new Octokit({ auth: token });
  }

  async createIssueForIncident(incident: Incident, service: ServiceConfig): Promise<string | null> {
    try {
      // Check if GitHub is enabled for this service
      if (!service.github?.enabled) {
        console.log(`GitHub integration disabled for ${service.serviceId}`);
        return null;
      }

      // Get service-specific Octokit instance
      const octokit = await this.getOctokit(service);
      if (!octokit) {
        console.error(`Cannot create GitHub issue for ${service.serviceId}: No token available`);
        return null;
      }

      // Use service-specific repo settings
      const owner = service.github.owner;
      const repo = service.github.repo;

      // Check if issue already exists for this incident
      if (incident.githubIssueId) {
        return incident.githubIssueUrl || null;
      }

      // Check for existing open issues for this service
      const existingIssues = await octokit.issues.listForRepo({
        owner,
        repo,
        state: 'open',
        labels: `service-health,${service.serviceId}`,
        per_page: 10
      });

      // If there's already an open issue for this service, don't create a new one
      if (existingIssues.data.length > 0) {
        console.log(`Existing issue found for ${service.serviceId}, skipping creation`);
        return existingIssues.data[0].html_url;
      }

      // Get recent health checks and heartbeats for context
      const recentHealthChecks = await this.mongodb.getRecentHealthChecks(service.serviceId, 5);
      const recentHeartbeats = await this.mongodb.getRecentHeartbeats(service.serviceId, 5);
      const tracking = await this.mongodb.getHeartbeatTracking(service.serviceId);

      // Build issue body
      const issueBody = this.buildIssueBody(incident, service, recentHealthChecks, recentHeartbeats, tracking);

      // Create GitHub issue with service-specific settings
      const labels = [
        ...this.getLabelsForIncident(incident, service),
        ...(service.github.labels || [])
      ];

      const issue = await octokit.issues.create({
        owner,
        repo,
        title: `[Monitor] ${service.serviceName} is experiencing issues`,
        body: issueBody,
        labels,
        assignees: service.github.assignees || []
      });

      // Update incident with GitHub issue info
      if (incident._id) {
        await this.mongodb.updateIncident(incident._id, {
          githubIssueId: issue.data.number,
          githubIssueUrl: issue.data.html_url
        });
      }

      console.log(`Created GitHub issue #${issue.data.number} for ${service.serviceId}`);
      return issue.data.html_url;

    } catch (error) {
      console.error('Error creating GitHub issue:', error);
      return null;
    }
  }

  private buildIssueBody(
    incident: Incident,
    service: ServiceConfig,
    healthChecks: any[],
    heartbeats: any[],
    tracking: any
  ): string {
    const detectionMethod = this.getDetectionMethodText(incident.detectedBy);
    const lastHeartbeat = heartbeats[0];
    const lastHealthCheck = healthChecks[0];

    let body = `## Automated Issue Report\n\n`;
    body += `**Service**: ${service.serviceName} (\`${service.serviceId}\`)\n`;
    body += `**Detection Method**: ${detectionMethod}\n`;
    body += `**Incident Type**: ${this.formatIncidentType(incident.incidentType)}\n`;
    body += `**Severity**: ${incident.severity}\n`;
    body += `**Detected At**: ${new Date(incident.detectedAt).toISOString()}\n\n`;

    // Health Check Status
    if (service.monitoringMode !== 'passive') {
      body += `### Health Check Status\n`;
      if (lastHealthCheck) {
        body += `- Last Check: ${new Date(lastHealthCheck.timestamp).toISOString()}\n`;
        body += `- Status: ${lastHealthCheck.status}\n`;
        body += `- Response Time: ${lastHealthCheck.responseTime}ms\n`;
        if (lastHealthCheck.errorMessage) {
          body += `- Error: ${lastHealthCheck.errorMessage}\n`;
        }
      } else {
        body += `- No health check data available\n`;
      }
      if (incident.errorDetails.failedChecks) {
        body += `- Failed Checks: ${incident.errorDetails.failedChecks}\n`;
      }
      body += `\n`;
    }

    // Heartbeat Status
    if (service.heartbeatEnabled) {
      body += `### Heartbeat Status\n`;
      if (tracking) {
        body += `- Last Heartbeat: ${tracking.lastHeartbeat ? new Date(tracking.lastHeartbeat).toISOString() : 'Never'}\n`;
        body += `- Missed Heartbeats: ${tracking.missedHeartbeats}\n`;
        body += `- Status: ${tracking.status}\n`;
        body += `- Uptime: ${tracking.uptimePercentage?.toFixed(2)}%\n`;
      }
      if (lastHeartbeat) {
        body += `- Last Known Metrics:\n`;
        body += `  - CPU: ${lastHeartbeat.metrics.cpu?.toFixed(1)}%\n`;
        body += `  - Memory: ${lastHeartbeat.metrics.memory?.percentage?.toFixed(1)}%\n`;
        if (lastHeartbeat.metrics.errorRate !== undefined) {
          body += `  - Error Rate: ${lastHeartbeat.metrics.errorRate}%\n`;
        }
        if (lastHeartbeat.metrics.averageResponseTime !== undefined) {
          body += `  - Avg Response Time: ${lastHeartbeat.metrics.averageResponseTime}ms\n`;
        }
      }
      body += `\n`;
    }

    // Recent Activity
    if (healthChecks.length > 0) {
      body += `### Recent Health Checks\n`;
      body += `\`\`\`\n`;
      for (const check of healthChecks.slice(0, 5)) {
        body += `${new Date(check.timestamp).toISOString()} - ${check.status} (${check.responseTime}ms)\n`;
      }
      body += `\`\`\`\n\n`;
    }

    if (heartbeats.length > 0) {
      body += `### Recent Heartbeats\n`;
      body += `\`\`\`\n`;
      for (const hb of heartbeats.slice(0, 5)) {
        body += `${new Date(hb.receivedAt).toISOString()} - ${hb.status} (latency: ${hb.latency}ms)\n`;
      }
      body += `\`\`\`\n\n`;
    }

    // Service Configuration
    body += `### Service Configuration\n`;
    body += `- Monitoring Mode: ${service.monitoringMode}\n`;
    if (service.heartbeatEnabled) {
      body += `- Expected Heartbeat Interval: ${service.expectedHeartbeatInterval}s\n`;
      body += `- Heartbeat Timeout: ${service.heartbeatTimeout}s\n`;
    }
    if (service.monitoringMode !== 'passive') {
      body += `- Health Check Interval: ${service.checkInterval}s\n`;
      body += `- Health Check Timeout: ${service.checkTimeout}ms\n`;
    }
    body += `\n`;

    // Error Details
    if (incident.errorDetails) {
      body += `### Error Details\n`;
      body += `\`\`\`json\n${JSON.stringify(incident.errorDetails, null, 2)}\`\`\`\n\n`;
    }

    body += `---\n`;
    body += `*This issue was automatically created by Mech-Monitor*\n`;
    body += `*Monitor URL: https://monitor.mech.is*`;

    return body;
  }

  private getDetectionMethodText(method: string): string {
    switch (method) {
      case 'active_check':
        return 'Health Check Failure';
      case 'heartbeat_monitor':
        return 'Missing Heartbeats';
      case 'user_report':
        return 'User Report';
      default:
        return method;
    }
  }

  private formatIncidentType(type: string): string {
    return type.split('_').map(word => 
      word.charAt(0).toUpperCase() + word.slice(1)
    ).join(' ');
  }

  private getLabelsForIncident(incident: Incident, service: ServiceConfig): string[] {
    const labels = ['automated', 'service-health', service.serviceId];
    
    // Add detection method label
    labels.push(incident.detectedBy.replace('_', '-'));
    
    // Add severity label
    labels.push(`severity-${incident.severity}`);
    
    // Add monitoring mode label
    labels.push(`mode-${service.monitoringMode}`);

    return labels;
  }

  async closeIssueForIncident(incident: Incident, service: ServiceConfig) {
    if (!incident.githubIssueId) return;

    // Check if GitHub is enabled for this service
    if (!service.github?.enabled) {
      return;
    }

    try {
      // Get service-specific Octokit instance
      const octokit = await this.getOctokit(service);
      if (!octokit) {
        console.error(`Cannot close GitHub issue for ${service.serviceId}: No token available`);
        return;
      }

      const owner = service.github.owner;
      const repo = service.github.repo;

      // Add resolution comment
      await octokit.issues.createComment({
        owner,
        repo,
        issue_number: incident.githubIssueId,
        body: this.buildResolutionComment(incident)
      });

      // Close the issue
      await octokit.issues.update({
        owner,
        repo,
        issue_number: incident.githubIssueId,
        state: 'closed'
      });

      console.log(`Closed GitHub issue #${incident.githubIssueId} in ${owner}/${repo}`);
    } catch (error) {
      console.error('Error closing GitHub issue:', error);
    }
  }

  private buildResolutionComment(incident: Incident): string {
    let comment = `## Incident Resolved\n\n`;
    comment += `The incident has been automatically resolved.\n\n`;
    
    if (incident.resolution) {
      comment += `**Resolution Type**: ${incident.resolution.resolvedBy}\n`;
      if (incident.resolution.resolutionNotes) {
        comment += `**Notes**: ${incident.resolution.resolutionNotes}\n`;
      }
      if (incident.resolution.rootCause) {
        comment += `**Root Cause**: ${incident.resolution.rootCause}\n`;
      }
    }
    
    comment += `\n**Resolved At**: ${new Date(incident.resolvedAt || new Date()).toISOString()}\n`;
    comment += `\n---\n`;
    comment += `*This comment was automatically added by Mech-Monitor*`;
    
    return comment;
  }
}
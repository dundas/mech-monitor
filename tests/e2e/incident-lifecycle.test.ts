/**
 * End-to-End Incident Lifecycle Tests
 * Tests complete incident workflows from detection to resolution
 */

import { EventEmitter } from 'events';
import {
  createMockServiceConfig,
  createMockHealthCheck,
  createMockIncident,
  mockSlackWebhookResponse,
} from '../utils/mocks';
import {
  TEST_SERVICES,
  PERFORMANCE_SCENARIOS,
} from '../utils/fixtures';

// Mock external dependencies for E2E testing
jest.mock('@slack/webhook', () => ({
  IncomingWebhook: jest.fn().mockImplementation((url) => ({
    send: jest.fn().mockImplementation(async (message) => {
      // Simulate Slack API response delay
      await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 200));
      
      if (url.includes('invalid')) {
        throw new Error('Invalid webhook URL');
      }
      
      return { ok: true, ts: Date.now().toString() };
    }),
  })),
}));

jest.mock('axios', () => ({
  get: jest.fn(),
}));

describe('End-to-End Incident Lifecycle', () => {
  let mockAxios: any;
  let slackNotifications: any[];
  let incidentDatabase: Map<string, any>;
  let serviceDatabase: Map<string, any>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAxios = require('axios');
    slackNotifications = [];
    incidentDatabase = new Map();
    serviceDatabase = new Map();
    
    // Set up environment variables
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/test-webhook';
    process.env.NOTIFICATION_WEBHOOK = 'https://hooks.slack.com/test-webhook';
    
    // Mock Slack webhook to capture notifications
    const { IncomingWebhook } = require('@slack/webhook');
    (IncomingWebhook as jest.Mock).mockImplementation(() => ({
      send: jest.fn().mockImplementation(async (message) => {
        slackNotifications.push({
          timestamp: Date.now(),
          message,
          delivered: true,
        });
        return { ok: true };
      }),
    }));
  });

  afterEach(() => {
    delete process.env.SLACK_WEBHOOK_URL;
    delete process.env.NOTIFICATION_WEBHOOK;
  });

  describe('Health Check Failure to Resolution Workflow', () => {
    it('should detect service failure and create incident with notification', async () => {
      const service = createMockServiceConfig({
        serviceId: 'critical-service',
        serviceName: 'Critical Service',
        healthEndpoint: 'https://critical-service.example.com/health',
        alertThresholds: {
          responseTime: 2000,
          errorRate: 5,
          heartbeatMissCount: 3,
        },
        notifications: {
          slackChannel: '#critical-alerts',
        },
      });
      
      // Store service in mock database
      serviceDatabase.set(service.serviceId, service);
      
      // Phase 1: Service becomes unhealthy
      mockAxios.get.mockRejectedValueOnce(new Error('Connection refused'));
      
      const incidentDetectionWorkflow = async () => {
        const startTime = Date.now();
        
        try {
          // Attempt health check
          const response = await mockAxios.get(service.healthEndpoint, {
            timeout: service.checkTimeout,
          });
        } catch (error) {
          // Create health check record
          const failedHealthCheck = createMockHealthCheck({
            serviceId: service.serviceId,
            status: 'unhealthy',
            errorMessage: error.message,
            statusCode: 0,
            responseTime: Date.now() - startTime,
            timestamp: new Date(),
          });
          
          // Check for existing incidents
          const existingIncident = Array.from(incidentDatabase.values()).find(
            incident => incident.serviceId === service.serviceId && incident.status === 'open'
          );
          
          if (!existingIncident) {
            // Create new incident
            const incident = createMockIncident({
              serviceId: service.serviceId,
              incidentType: 'health_check_failure',
              status: 'open',
              severity: 'major',
              detectedAt: new Date(),
              errorDetails: {
                message: error.message,
                statusCode: 0,
                failedChecks: 1,
                healthCheckId: failedHealthCheck.timestamp?.getTime().toString(),
              },
            });
            
            incidentDatabase.set(`incident_${Date.now()}`, incident);
            
            // Send Slack notification
            const slackMessage = {
              text: `🚨 ${service.serviceName} Alert`,
              blocks: [
                {
                  type: 'header',
                  text: {
                    type: 'plain_text',
                    text: `${service.serviceName} - MAJOR Alert`,
                  },
                },
                {
                  type: 'section',
                  fields: [
                    { type: 'mrkdwn', text: `*Service:*\n${service.serviceId}` },
                    { type: 'mrkdwn', text: `*Type:*\nhealth_check_failure` },
                    { type: 'mrkdwn', text: `*Status:*\nopen` },
                    { type: 'mrkdwn', text: `*Detected:*\n${incident.detectedAt?.toLocaleString()}` },
                  ],
                },
                {
                  type: 'section',
                  text: {
                    type: 'mrkdwn',
                    text: `*Error Details:*\n${error.message}`,
                  },
                },
              ],
            };
            
            const webhook = new (require('@slack/webhook').IncomingWebhook)(process.env.SLACK_WEBHOOK_URL);
            await webhook.send(slackMessage);
            
            return { incident, healthCheck: failedHealthCheck };
          }
        }
      };
      
      const result = await incidentDetectionWorkflow();
      
      // Verify incident detection
      expect(result).toBeDefined();
      expect(result!.incident.serviceId).toBe('critical-service');
      expect(result!.incident.status).toBe('open');
      expect(result!.incident.severity).toBe('major');
      expect(result!.healthCheck.status).toBe('unhealthy');
      
      // Verify Slack notification
      expect(slackNotifications).toHaveLength(1);
      expect(slackNotifications[0].message.text).toContain('Critical Service Alert');
      expect(slackNotifications[0].delivered).toBe(true);
      
      // Verify database state
      expect(incidentDatabase.size).toBe(1);
    });

    it('should resolve incident when service recovers with resolution notification', async () => {
      const service = serviceDatabase.get('critical-service') || createMockServiceConfig({
        serviceId: 'critical-service',
        serviceName: 'Critical Service',
      });
      
      // Create existing open incident
      const existingIncident = createMockIncident({
        serviceId: service.serviceId,
        incidentType: 'health_check_failure',
        status: 'open',
        severity: 'major',
        detectedAt: new Date(Date.now() - 300000), // 5 minutes ago
      });
      
      incidentDatabase.set('existing_incident', existingIncident);
      
      // Phase 2: Service recovers
      mockAxios.get.mockResolvedValueOnce({
        status: 200,
        data: { status: 'healthy', uptime: 3600 },
      });
      
      const incidentResolutionWorkflow = async () => {
        const startTime = Date.now();
        
        // Successful health check
        const response = await mockAxios.get(service.healthEndpoint);
        
        // Create healthy check record
        const healthyCheck = createMockHealthCheck({
          serviceId: service.serviceId,
          status: 'healthy',
          statusCode: response.status,
          responseTime: Date.now() - startTime,
          timestamp: new Date(),
          metadata: response.data,
        });
        
        // Find and resolve open incident
        const openIncident = Array.from(incidentDatabase.values()).find(
          incident => incident.serviceId === service.serviceId && incident.status === 'open'
        );
        
        if (openIncident) {
          // Update incident to resolved
          openIncident.status = 'resolved';
          openIncident.resolvedAt = new Date();
          openIncident.resolutionDuration = openIncident.resolvedAt.getTime() - 
                                          openIncident.detectedAt.getTime();
          
          // Send resolution notification
          const resolutionMessage = {
            text: `✅ ${service.serviceName} Recovered`,
            blocks: [
              {
                type: 'header',
                text: {
                  type: 'plain_text',
                  text: `${service.serviceName} - Service Recovered`,
                },
              },
              {
                type: 'section',
                fields: [
                  { type: 'mrkdwn', text: `*Service:*\n${service.serviceId}` },
                  { type: 'mrkdwn', text: `*Resolution Time:*\n${openIncident.resolvedAt.toLocaleString()}` },
                  { type: 'mrkdwn', text: `*Downtime:*\n${Math.round(openIncident.resolutionDuration / 1000)}s` },
                ],
              },
            ],
          };
          
          const webhook = new (require('@slack/webhook').IncomingWebhook)(process.env.SLACK_WEBHOOK_URL);
          await webhook.send(resolutionMessage);
          
          return { resolvedIncident: openIncident, healthCheck: healthyCheck };
        }
      };
      
      const result = await incidentResolutionWorkflow();
      
      // Verify incident resolution
      expect(result).toBeDefined();
      expect(result!.resolvedIncident.status).toBe('resolved');
      expect(result!.resolvedIncident.resolvedAt).toBeDefined();
      expect(result!.resolvedIncident.resolutionDuration).toBeGreaterThan(0);
      expect(result!.healthCheck.status).toBe('healthy');
      
      // Verify resolution notification
      expect(slackNotifications).toHaveLength(2); // Detection + resolution
      expect(slackNotifications[1].message.text).toContain('Recovered');
      expect(slackNotifications[1].delivered).toBe(true);
    });

    it('should handle escalation for prolonged incidents', async () => {
      const service = createMockServiceConfig({
        serviceId: 'escalation-service',
        serviceName: 'Escalation Service',
        alertThresholds: {
          responseTime: 1000,
          errorRate: 2,
          heartbeatMissCount: 2,
        },
      });
      
      // Create incident that's been open for a while
      const prolongedIncident = createMockIncident({
        serviceId: service.serviceId,
        incidentType: 'health_check_failure',
        status: 'open',
        severity: 'major',
        detectedAt: new Date(Date.now() - 1800000), // 30 minutes ago
        errorDetails: {
          message: 'Service unavailable',
          failedChecks: 10,
          consecutiveFailures: 10,
        },
      });
      
      incidentDatabase.set('prolonged_incident', prolongedIncident);
      
      // Continue failing health checks
      mockAxios.get.mockRejectedValue(new Error('Service still unavailable'));
      
      const escalationWorkflow = async () => {
        const currentTime = Date.now();
        const incidentAge = currentTime - prolongedIncident.detectedAt.getTime();
        const thirtyMinutes = 30 * 60 * 1000;
        
        // Check if incident needs escalation
        if (incidentAge > thirtyMinutes && prolongedIncident.severity !== 'critical') {
          // Escalate to critical
          prolongedIncident.severity = 'critical';
          prolongedIncident.escalatedAt = new Date();
          prolongedIncident.errorDetails.failedChecks += 1;
          
          // Send escalation notification
          const escalationMessage = {
            text: `🔥 ESCALATED: ${service.serviceName} - Critical Alert`,
            blocks: [
              {
                type: 'header',
                text: {
                  type: 'plain_text',
                  text: `🔥 ${service.serviceName} - ESCALATED TO CRITICAL`,
                },
              },
              {
                type: 'section',
                fields: [
                  { type: 'mrkdwn', text: `*Service:*\n${service.serviceId}` },
                  { type: 'mrkdwn', text: `*Downtime:*\n${Math.round(incidentAge / 1000 / 60)} minutes` },
                  { type: 'mrkdwn', text: `*Failed Checks:*\n${prolongedIncident.errorDetails.failedChecks}` },
                  { type: 'mrkdwn', text: `*Escalated:*\n${prolongedIncident.escalatedAt?.toLocaleString()}` },
                ],
              },
              {
                type: 'section',
                text: {
                  type: 'mrkdwn',
                  text: '*🚨 Manual intervention may be required*',
                },
              },
            ],
          };
          
          const webhook = new (require('@slack/webhook').IncomingWebhook)(process.env.SLACK_WEBHOOK_URL);
          await webhook.send(escalationMessage);
          
          return { escalatedIncident: prolongedIncident };
        }
        
        return null;
      };
      
      const result = await escalationWorkflow();
      
      // Verify escalation
      expect(result).toBeDefined();
      expect(result!.escalatedIncident.severity).toBe('critical');
      expect(result!.escalatedIncident.escalatedAt).toBeDefined();
      
      // Verify escalation notification
      const escalationNotification = slackNotifications[slackNotifications.length - 1];
      expect(escalationNotification.message.text).toContain('ESCALATED');
      expect(escalationNotification.message.text).toContain('Critical Alert');
    });
  });

  describe('Heartbeat Timeout to Recovery Workflow', () => {
    it('should detect heartbeat timeout and create critical incident', async () => {
      const service = createMockServiceConfig({
        serviceId: 'heartbeat-service',
        serviceName: 'Heartbeat Service',
        heartbeatEnabled: true,
        expectedHeartbeatInterval: 60, // 1 minute
        heartbeatTimeout: 180, // 3 minutes
      });
      
      // Simulate missing heartbeat scenario
      const lastHeartbeatTime = Date.now() - 250000; // 4+ minutes ago
      const timeoutThreshold = service.heartbeatTimeout * 1000; // 3 minutes in ms
      
      const heartbeatTimeoutWorkflow = async () => {
        const currentTime = Date.now();
        const timeSinceLastHeartbeat = currentTime - lastHeartbeatTime;
        
        if (timeSinceLastHeartbeat > timeoutThreshold) {
          // Check for existing heartbeat timeout incident
          const existingTimeoutIncident = Array.from(incidentDatabase.values()).find(
            incident => 
              incident.serviceId === service.serviceId && 
              incident.status === 'open' &&
              incident.incidentType === 'heartbeat_timeout'
          );
          
          if (!existingTimeoutIncident) {
            // Create critical heartbeat timeout incident
            const timeoutIncident = createMockIncident({
              serviceId: service.serviceId,
              incidentType: 'heartbeat_timeout',
              status: 'open',
              severity: 'critical',
              detectedAt: new Date(),
              detectedBy: 'heartbeat_monitor',
              errorDetails: {
                message: `No heartbeat received for ${Math.floor(timeSinceLastHeartbeat / 1000)} seconds`,
                lastHeartbeat: new Date(lastHeartbeatTime).toISOString(),
                expectedInterval: service.expectedHeartbeatInterval,
                timeoutThreshold: service.heartbeatTimeout,
                missedIntervals: Math.floor(timeSinceLastHeartbeat / (service.expectedHeartbeatInterval * 1000)),
              },
            });
            
            incidentDatabase.set(`heartbeat_timeout_${Date.now()}`, timeoutIncident);
            
            // Send critical alert
            const criticalAlert = {
              text: `🚨 CRITICAL: ${service.serviceName} - Heartbeat Timeout`,
              blocks: [
                {
                  type: 'header',
                  text: {
                    type: 'plain_text',
                    text: `🚨 ${service.serviceName} - HEARTBEAT TIMEOUT`,
                  },
                },
                {
                  type: 'section',
                  fields: [
                    { type: 'mrkdwn', text: `*Service:*\n${service.serviceId}` },
                    { type: 'mrkdwn', text: `*Last Heartbeat:*\n${new Date(lastHeartbeatTime).toLocaleString()}` },
                    { type: 'mrkdwn', text: `*Silent Duration:*\n${Math.round(timeSinceLastHeartbeat / 1000 / 60)} minutes` },
                    { type: 'mrkdwn', text: `*Missed Intervals:*\n${timeoutIncident.errorDetails.missedIntervals}` },
                  ],
                },
                {
                  type: 'section',
                  text: {
                    type: 'mrkdwn',
                    text: '*🔥 Service may be down - immediate attention required*',
                  },
                },
              ],
            };
            
            const webhook = new (require('@slack/webhook').IncomingWebhook)(process.env.SLACK_WEBHOOK_URL);
            await webhook.send(criticalAlert);
            
            return { timeoutIncident };
          }
        }
        
        return null;
      };
      
      const result = await heartbeatTimeoutWorkflow();
      
      // Verify timeout incident creation
      expect(result).toBeDefined();
      expect(result!.timeoutIncident.severity).toBe('critical');
      expect(result!.timeoutIncident.incidentType).toBe('heartbeat_timeout');
      expect(result!.timeoutIncident.errorDetails.missedIntervals).toBeGreaterThan(3);
      
      // Verify critical notification
      const notification = slackNotifications[slackNotifications.length - 1];
      expect(notification.message.text).toContain('HEARTBEAT TIMEOUT');
      expect(notification.message.text).toContain('CRITICAL');
    });

    it('should resolve heartbeat timeout when heartbeat resumes', async () => {
      const service = createMockServiceConfig({
        serviceId: 'heartbeat-service',
        serviceName: 'Heartbeat Service',
        heartbeatEnabled: true,
      });
      
      // Set up token for heartbeat authentication
      process.env.TOKEN_HEARTBEAT_SERVICE = 'heartbeat-service-token';
      
      // Create existing timeout incident
      const timeoutIncident = Array.from(incidentDatabase.values()).find(
        incident => incident.incidentType === 'heartbeat_timeout'
      ) || createMockIncident({
        serviceId: service.serviceId,
        incidentType: 'heartbeat_timeout',
        status: 'open',
        severity: 'critical',
        detectedAt: new Date(Date.now() - 300000),
      });
      
      if (!Array.from(incidentDatabase.values()).includes(timeoutIncident)) {
        incidentDatabase.set('timeout_incident', timeoutIncident);
      }
      
      const heartbeatRecoveryWorkflow = async () => {
        // Simulate receiving heartbeat
        const heartbeatPayload = {
          serviceId: service.serviceId,
          token: 'heartbeat-service-token',
          status: 'healthy',
          timestamp: new Date().toISOString(),
          metrics: {
            cpu: 25,
            memory: { used: 2048, total: 8192, percentage: 25 },
            uptime: 7200,
          },
        };
        
        // Validate heartbeat token
        const expectedToken = process.env[`TOKEN_${service.serviceId.toUpperCase().replace(/-/g, '_')}`];
        if (heartbeatPayload.token !== expectedToken) {
          throw new Error('Invalid token');
        }
        
        // Find and resolve timeout incident
        const openTimeoutIncident = Array.from(incidentDatabase.values()).find(
          incident => 
            incident.serviceId === service.serviceId && 
            incident.status === 'open' &&
            incident.incidentType === 'heartbeat_timeout'
        );
        
        if (openTimeoutIncident && heartbeatPayload.status === 'healthy') {
          // Resolve timeout incident
          openTimeoutIncident.status = 'resolved';
          openTimeoutIncident.resolvedAt = new Date();
          openTimeoutIncident.resolutionDuration = 
            openTimeoutIncident.resolvedAt.getTime() - openTimeoutIncident.detectedAt.getTime();
          openTimeoutIncident.resolvedBy = 'heartbeat_restored';
          
          // Send recovery notification
          const recoveryMessage = {
            text: `💚 ${service.serviceName} - Heartbeat Restored`,
            blocks: [
              {
                type: 'header',
                text: {
                  type: 'plain_text',
                  text: `💚 ${service.serviceName} - Heartbeat Restored`,
                },
              },
              {
                type: 'section',
                fields: [
                  { type: 'mrkdwn', text: `*Service:*\n${service.serviceId}` },
                  { type: 'mrkdwn', text: `*Restored:*\n${openTimeoutIncident.resolvedAt.toLocaleString()}` },
                  { type: 'mrkdwn', text: `*Downtime:*\n${Math.round(openTimeoutIncident.resolutionDuration / 1000 / 60)} minutes` },
                  { type: 'mrkdwn', text: `*Status:*\n${heartbeatPayload.status}` },
                ],
              },
              {
                type: 'section',
                text: {
                  type: 'mrkdwn',
                  text: '✅ *Service is now responding normally*',
                },
              },
            ],
          };
          
          const webhook = new (require('@slack/webhook').IncomingWebhook)(process.env.SLACK_WEBHOOK_URL);
          await webhook.send(recoveryMessage);
          
          return {
            resolvedIncident: openTimeoutIncident,
            heartbeat: heartbeatPayload,
          };
        }
        
        return null;
      };
      
      const result = await heartbeatRecoveryWorkflow();
      
      // Verify heartbeat recovery
      expect(result).toBeDefined();
      expect(result!.resolvedIncident.status).toBe('resolved');
      expect(result!.resolvedIncident.resolvedBy).toBe('heartbeat_restored');
      expect(result!.heartbeat.status).toBe('healthy');
      
      // Verify recovery notification
      const recoveryNotification = slackNotifications[slackNotifications.length - 1];
      expect(recoveryNotification.message.text).toContain('Heartbeat Restored');
      expect(recoveryNotification.delivered).toBe(true);
      
      // Clean up
      delete process.env.TOKEN_HEARTBEAT_SERVICE;
    });
  });

  describe('Multi-Service Incident Coordination', () => {
    it('should handle cascading failures across multiple services', async () => {
      const services = [
        createMockServiceConfig({ serviceId: 'service-a', serviceName: 'Service A' }),
        createMockServiceConfig({ serviceId: 'service-b', serviceName: 'Service B' }),
        createMockServiceConfig({ serviceId: 'service-c', serviceName: 'Service C' }),
      ];
      
      // Simulate cascading failure
      const cascadingFailureWorkflow = async () => {
        const incidents = [];
        
        for (let i = 0; i < services.length; i++) {
          const service = services[i];
          
          // Simulate staggered failures
          await new Promise(resolve => setTimeout(resolve, i * 100));
          
          // Mock failing health check
          mockAxios.get.mockRejectedValueOnce(new Error(`Cascade failure ${i + 1}`));
          
          try {
            await mockAxios.get(service.healthEndpoint);
          } catch (error) {
            const incident = createMockIncident({
              serviceId: service.serviceId,
              incidentType: 'health_check_failure',
              status: 'open',
              severity: i === 0 ? 'critical' : 'major', // First failure is critical
              detectedAt: new Date(),
              errorDetails: {
                message: error.message,
                cascadeLevel: i + 1,
                relatedServices: services.slice(0, i).map(s => s.serviceId),
              },
            });
            
            incidents.push(incident);
            incidentDatabase.set(`cascade_${service.serviceId}`, incident);
            
            // Send notification with cascade context
            const cascadeMessage = {
              text: `${i === 0 ? '🔥' : '⚠️'} ${service.serviceName} - ${incident.severity.toUpperCase()} Alert`,
              blocks: [
                {
                  type: 'header',
                  text: {
                    type: 'plain_text',
                    text: `${service.serviceName} - ${incident.severity.toUpperCase()} Alert`,
                  },
                },
                {
                  type: 'section',
                  fields: [
                    { type: 'mrkdwn', text: `*Service:*\n${service.serviceId}` },
                    { type: 'mrkdwn', text: `*Cascade Level:*\n${i + 1}` },
                    { type: 'mrkdwn', text: `*Related Failures:*\n${incident.errorDetails.relatedServices.join(', ') || 'None'}` },
                  ],
                },
              ],
            };
            
            if (i > 0) {
              cascadeMessage.blocks.push({
                type: 'section',
                text: {
                  type: 'mrkdwn',
                  text: `⚠️ *Potential cascading failure detected*`,
                },
              });
            }
            
            const webhook = new (require('@slack/webhook').IncomingWebhook)(process.env.SLACK_WEBHOOK_URL);
            await webhook.send(cascadeMessage);
          }
        }
        
        return incidents;
      };
      
      const incidents = await cascadingFailureWorkflow();
      
      // Verify cascading failure handling
      expect(incidents).toHaveLength(3);
      expect(incidents[0].severity).toBe('critical'); // First failure
      expect(incidents[1].severity).toBe('major');
      expect(incidents[2].severity).toBe('major');
      
      // Verify all incidents have cascade context
      incidents.forEach((incident, index) => {
        expect(incident.errorDetails.cascadeLevel).toBe(index + 1);
        if (index > 0) {
          expect(incident.errorDetails.relatedServices.length).toBeGreaterThan(0);
        }
      });
      
      // Verify notifications sent for all failures
      expect(slackNotifications.length).toBeGreaterThanOrEqual(3);
    });

    it('should coordinate recovery across multiple services', async () => {
      // Set up services that need to recover in order
      const services = ['service-a', 'service-b', 'service-c'];
      
      const coordinatedRecoveryWorkflow = async () => {
        const recoveredServices = [];
        
        // Services recover in reverse order (C, B, A)
        for (let i = services.length - 1; i >= 0; i--) {
          const serviceId = services[i];
          
          // Mock successful health check
          mockAxios.get.mockResolvedValueOnce({
            status: 200,
            data: { status: 'healthy', uptime: 3600 },
          });
          
          // Find and resolve incident
          const incident = Array.from(incidentDatabase.values()).find(
            inc => inc.serviceId === serviceId && inc.status === 'open'
          );
          
          if (incident) {
            incident.status = 'resolved';
            incident.resolvedAt = new Date();
            incident.recoveryOrder = services.length - i;
            
            recoveredServices.push({
              serviceId,
              recoveryOrder: incident.recoveryOrder,
              resolvedAt: incident.resolvedAt,
            });
            
            // Send recovery notification
            const recoveryMessage = {
              text: `✅ ${serviceId} Recovered (${incident.recoveryOrder}/${services.length})`,
              blocks: [
                {
                  type: 'section',
                  text: {
                    type: 'mrkdwn',
                    text: `✅ *${serviceId}* recovered (${incident.recoveryOrder}/${services.length})`,
                  },
                },
              ],
            };
            
            const webhook = new (require('@slack/webhook').IncomingWebhook)(process.env.SLACK_WEBHOOK_URL);
            await webhook.send(recoveryMessage);
            
            // Brief delay between recoveries
            await new Promise(resolve => setTimeout(resolve, 100));
          }
        }
        
        return recoveredServices;
      };
      
      const recoveredServices = await coordinatedRecoveryWorkflow();
      
      // Verify coordinated recovery
      expect(recoveredServices).toHaveLength(3);
      expect(recoveredServices[0].serviceId).toBe('service-c'); // First to recover
      expect(recoveredServices[2].serviceId).toBe('service-a'); // Last to recover
      
      // Verify recovery order
      recoveredServices.forEach((service, index) => {
        expect(service.recoveryOrder).toBe(index + 1);
      });
      
      // Verify all incidents resolved
      const openIncidents = Array.from(incidentDatabase.values()).filter(
        incident => incident.status === 'open'
      );
      expect(openIncidents).toHaveLength(0);
    });
  });
});
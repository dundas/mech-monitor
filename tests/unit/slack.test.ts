import { SlackIntegration } from '../../src/lib/slack';
import { MongoDBClient } from '../../src/lib/mongodb';
import { Incident, ServiceConfig, HealthCheck, Heartbeat, HeartbeatTracking } from '../../src/types';
import {
  createMockEnv,
  createMockServiceConfig,
  createMockIncident,
  createMockHealthCheck,
  createMockHeartbeat,
  createMockHeartbeatTracking,
  mockSlackWebhookResponse,
} from '../utils/mocks';
import { SCENARIOS } from '../utils/fixtures';
import { addMinutes } from '../utils/helpers';

describe('SlackIntegration', () => {
  let slackIntegration: SlackIntegration;
  let mockMongoDB: jest.Mocked<MongoDBClient>;
  let env: any;

  beforeEach(() => {
    env = createMockEnv({
      NOTIFICATION_WEBHOOK: 'https://hooks.slack.com/test-webhook',
      WEBHOOK_MECH_QUEUE: 'https://hooks.slack.com/queue-webhook',
    });

    mockMongoDB = {
      getRecentHealthChecks: jest.fn().mockResolvedValue([]),
      getRecentHeartbeats: jest.fn().mockResolvedValue([]),
      getHeartbeatTracking: jest.fn().mockResolvedValue(null),
      getServiceConfig: jest.fn().mockResolvedValue(null),
      getAllServiceConfigs: jest.fn().mockResolvedValue([]),
      getDashboardMetrics: jest.fn().mockResolvedValue({
        totalServices: 5,
        activeIncidents: 1,
        resolvedIncidentsToday: 3,
      }),
    } as any;

    slackIntegration = new SlackIntegration(env, mockMongoDB);
  });

  describe('getWebhookUrl', () => {
    it('should use service-specific webhook URL from config', () => {
      const service = createMockServiceConfig({
        notifications: {
          webhookUrl: 'https://hooks.slack.com/service-specific',
        },
      });

      const url = slackIntegration['getWebhookUrl'](service);
      expect(url).toBe('https://hooks.slack.com/service-specific');
    });

    it('should use service-specific environment variable', () => {
      const service = createMockServiceConfig({
        serviceId: 'mech-queue',
        notifications: {}, // No webhook URL in config
      });

      const url = slackIntegration['getWebhookUrl'](service);
      expect(url).toBe('https://hooks.slack.com/queue-webhook');
    });

    it('should fall back to default webhook', () => {
      const service = createMockServiceConfig({
        serviceId: 'unknown-service',
        notifications: {},
      });

      const url = slackIntegration['getWebhookUrl'](service);
      expect(url).toBe('https://hooks.slack.com/test-webhook');
    });

    it('should return null when no webhook configured', () => {
      env.NOTIFICATION_WEBHOOK = undefined;
      const service = createMockServiceConfig({
        serviceId: 'unknown-service',
        notifications: {},
      });

      const url = slackIntegration['getWebhookUrl'](service);
      expect(url).toBeNull();
    });

    it('should handle service ID with dashes for env var lookup', () => {
      env.WEBHOOK_MECH_LLM_SERVICE = 'https://hooks.slack.com/llm-webhook';
      
      const service = createMockServiceConfig({
        serviceId: 'mech-llm-service',
        notifications: {},
      });

      const url = slackIntegration['getWebhookUrl'](service);
      expect(url).toBe('https://hooks.slack.com/llm-webhook');
    });
  });

  describe('sendIncidentAlert', () => {
    let incident: Incident;
    let service: ServiceConfig;
    let healthChecks: HealthCheck[];
    let heartbeats: Heartbeat[];
    let tracking: HeartbeatTracking;

    beforeEach(() => {
      incident = createMockIncident({
        serviceId: 'test-service',
        incidentType: 'health_check_failure',
        severity: 'major',
        detectedBy: 'active_check',
        errorDetails: {
          message: 'Service health check failed',
          statusCode: 500,
          failedChecks: 3,
        },
      });

      service = createMockServiceConfig({
        serviceId: 'test-service',
        serviceName: 'Test Service',
        notifications: {
          slackChannel: '#test-alerts',
        },
      });

      healthChecks = [
        createMockHealthCheck({
          status: 'unhealthy',
          responseTime: 5000,
        }),
      ];

      heartbeats = [
        createMockHeartbeat({
          metrics: {
            cpu: 45,
            memory: { used: 2048, total: 4096, percentage: 50 },
            uptime: 3600,
            errorRate: 2.5,
          },
        }),
      ];

      tracking = createMockHeartbeatTracking({
        status: 'active',
        missedHeartbeats: 0,
        uptimePercentage: 98.5,
      });

      mockMongoDB.getRecentHealthChecks.mockResolvedValue(healthChecks);
      mockMongoDB.getRecentHeartbeats.mockResolvedValue(heartbeats);
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(tracking);
    });

    it('should send successful incident alert', async () => {
      mockSlackWebhookResponse(true);

      const result = await slackIntegration.sendIncidentAlert(incident, service);

      expect(result).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        'https://hooks.slack.com/test-webhook',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('Test Service Alert'),
        })
      );
    });

    it('should format incident message correctly', async () => {
      mockSlackWebhookResponse(true);

      await slackIntegration.sendIncidentAlert(incident, service);

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      
      expect(callBody).toMatchObject({
        text: expect.stringContaining('Test Service Alert'),
        attachments: [
          expect.objectContaining({
            color: 'warning', // major severity
            title: 'Test Service is experiencing issues',
            title_link: 'https://monitor.mech.is/services/test-service',
            fields: expect.arrayContaining([
              expect.objectContaining({
                title: 'Service',
                value: 'test-service',
              }),
              expect.objectContaining({
                title: 'Severity',
                value: 'MAJOR',
              }),
              expect.objectContaining({
                title: 'Detection Method',
                value: 'Health Check',
              }),
            ]),
          }),
        ],
      });
    });

    it('should include health check status in message', async () => {
      mockSlackWebhookResponse(true);

      await slackIntegration.sendIncidentAlert(incident, service);

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      const statusField = callBody.attachments[0].fields.find((f: any) => f.title === 'Status Summary');
      
      expect(statusField.value).toContain('Last health check: unhealthy (5000ms)');
      expect(statusField.value).toContain('Heartbeat status: active');
      expect(statusField.value).toContain('Uptime: 98.50%');
    });

    it('should handle different severity levels with correct colors', async () => {
      const severityTests = [
        { severity: 'critical', expectedColor: 'danger' },
        { severity: 'major', expectedColor: 'warning' },
        { severity: 'minor', expectedColor: 'warning' },
      ];

      for (const test of severityTests) {
        mockSlackWebhookResponse(true);
        
        const testIncident = { ...incident, severity: test.severity as any };
        await slackIntegration.sendIncidentAlert(testIncident, service);

        const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(callBody.attachments[0].color).toBe(test.expectedColor);
        
        jest.clearAllMocks();
      }
    });

    it('should handle different detection methods', async () => {
      const detectionTests = [
        { detectedBy: 'active_check', expected: 'Health Check' },
        { detectedBy: 'heartbeat_monitor', expected: 'Heartbeat Monitor' },
        { detectedBy: 'user_report', expected: 'User Report' },
      ];

      for (const test of detectionTests) {
        mockSlackWebhookResponse(true);
        
        const testIncident = { ...incident, detectedBy: test.detectedBy as any };
        await slackIntegration.sendIncidentAlert(testIncident, service);

        const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        const detectionField = callBody.attachments[0].fields.find((f: any) => f.title === 'Detection Method');
        expect(detectionField.value).toBe(test.expected);
        
        jest.clearAllMocks();
      }
    });

    it('should handle missing webhook gracefully', async () => {
      const serviceWithoutWebhook = { ...service, notifications: {} };
      env.NOTIFICATION_WEBHOOK = undefined;

      const result = await slackIntegration.sendIncidentAlert(incident, serviceWithoutWebhook);

      expect(result).toBe(false);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should handle webhook failures', async () => {
      mockSlackWebhookResponse(false);

      const result = await slackIntegration.sendIncidentAlert(incident, service);

      expect(result).toBe(false);
    });

    it('should handle network errors', async () => {
      (global.fetch as jest.Mock).mockRejectedValue(new Error('Network error'));

      const result = await slackIntegration.sendIncidentAlert(incident, service);

      expect(result).toBe(false);
    });

    it('should include metrics when available', async () => {
      mockSlackWebhookResponse(true);

      await slackIntegration.sendIncidentAlert(incident, service);

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      const statusField = callBody.attachments[0].fields.find((f: any) => f.title === 'Status Summary');
      
      // Should include metrics from heartbeat
      expect(statusField.value).toContain('CPU: 45.0%');
      expect(statusField.value).toContain('Memory: 50.0%');
      expect(statusField.value).toContain('Error Rate: 2.5%');
    });

    it('should handle missing data gracefully', async () => {
      mockMongoDB.getRecentHealthChecks.mockResolvedValue([]);
      mockMongoDB.getRecentHeartbeats.mockResolvedValue([]);
      mockMongoDB.getHeartbeatTracking.mockResolvedValue(null);
      mockSlackWebhookResponse(true);

      const result = await slackIntegration.sendIncidentAlert(incident, service);

      expect(result).toBe(true);
      
      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      const statusField = callBody.attachments[0].fields.find((f: any) => f.title === 'Status Summary');
      expect(statusField.value).toBe('No status data available');
    });
  });

  describe('sendResolutionAlert', () => {
    let incident: Incident;
    let service: ServiceConfig;

    beforeEach(() => {
      incident = createMockIncident({
        serviceId: 'test-service',
        status: 'resolved',
        detectedAt: new Date('2024-01-01T10:00:00Z'),
        resolvedAt: new Date('2024-01-01T10:15:00Z'), // 15 minutes later
        resolution: {
          resolvedBy: 'auto',
          resolutionNotes: 'Service recovered automatically',
        },
      });

      service = createMockServiceConfig({
        serviceId: 'test-service',
        serviceName: 'Test Service',
      });
    });

    it('should send successful resolution alert', async () => {
      mockSlackWebhookResponse(true);

      const result = await slackIntegration.sendResolutionAlert(incident, service);

      expect(result).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        'https://hooks.slack.com/test-webhook',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('Test Service Recovered'),
        })
      );
    });

    it('should calculate and display downtime duration', async () => {
      mockSlackWebhookResponse(true);

      await slackIntegration.sendResolutionAlert(incident, service);

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      const durationField = callBody.attachments[0].fields.find((f: any) => f.title === 'Downtime Duration');
      
      expect(durationField.value).toBe('15m 0s');
    });

    it('should handle different resolution types', async () => {
      const resolutionTests = [
        { resolvedBy: 'auto', expected: 'Automatically resolved' },
        { resolvedBy: 'manual', expected: 'Manually resolved' },
      ];

      for (const test of resolutionTests) {
        mockSlackWebhookResponse(true);
        
        const testIncident = {
          ...incident,
          resolution: { resolvedBy: test.resolvedBy as any },
        };
        await slackIntegration.sendResolutionAlert(testIncident, service);

        const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        const resolutionField = callBody.attachments[0].fields.find((f: any) => f.title === 'Resolution');
        expect(resolutionField.value).toBe(test.expected);
        
        jest.clearAllMocks();
      }
    });

    it('should handle missing resolution time', async () => {
      const incidentWithoutResolvedAt = { ...incident, resolvedAt: undefined };
      mockSlackWebhookResponse(true);

      await slackIntegration.sendResolutionAlert(incidentWithoutResolvedAt, service);

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      const durationField = callBody.attachments[0].fields.find((f: any) => f.title === 'Downtime Duration');
      
      expect(durationField.value).toBe('Unknown');
    });
  });

  describe('sendHeartbeatTimeoutAlert', () => {
    let service: ServiceConfig;

    beforeEach(() => {
      service = createMockServiceConfig({
        serviceId: 'test-service',
        serviceName: 'Test Service',
        expectedHeartbeatInterval: 60,
        heartbeatTimeout: 120,
      });

      mockMongoDB.getServiceConfig.mockResolvedValue(service);
    });

    it('should send heartbeat timeout alert', async () => {
      mockSlackWebhookResponse(true);

      const result = await slackIntegration.sendHeartbeatTimeoutAlert('test-service', 5);

      expect(result).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        'https://hooks.slack.com/test-webhook',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('Test Service Heartbeat Timeout'),
        })
      );
    });

    it('should include service configuration details', async () => {
      mockSlackWebhookResponse(true);

      await slackIntegration.sendHeartbeatTimeoutAlert('test-service', 3);

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      const fields = callBody.attachments[0].fields;
      
      const intervalField = fields.find((f: any) => f.title === 'Expected Interval');
      const timeoutField = fields.find((f: any) => f.title === 'Timeout Threshold');
      const missedField = fields.find((f: any) => f.title === 'Missed Count');
      
      expect(intervalField.value).toBe('60s');
      expect(timeoutField.value).toBe('120s');
      expect(missedField.value).toBe('3');
    });

    it('should return false for non-existent service', async () => {
      mockMongoDB.getServiceConfig.mockResolvedValue(null);

      const result = await slackIntegration.sendHeartbeatTimeoutAlert('nonexistent', 5);

      expect(result).toBe(false);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should handle webhook errors', async () => {
      (global.fetch as jest.Mock).mockRejectedValue(new Error('Network error'));

      const result = await slackIntegration.sendHeartbeatTimeoutAlert('test-service', 5);

      expect(result).toBe(false);
    });
  });

  describe('sendDailySummary', () => {
    let services: ServiceConfig[];

    beforeEach(() => {
      services = [
        createMockServiceConfig({ serviceId: 'service-1', serviceName: 'Service 1' }),
        createMockServiceConfig({ serviceId: 'service-2', serviceName: 'Service 2' }),
        createMockServiceConfig({ serviceId: 'service-3', serviceName: 'Service 3' }),
      ];

      mockMongoDB.getAllServiceConfigs.mockResolvedValue(services);
      
      // Mock individual service data
      mockMongoDB.getHeartbeatTracking
        .mockResolvedValueOnce(createMockHeartbeatTracking({ uptimePercentage: 99 }))
        .mockResolvedValueOnce(createMockHeartbeatTracking({ uptimePercentage: 95 }))
        .mockResolvedValueOnce(createMockHeartbeatTracking({ uptimePercentage: 97 }));

      mockMongoDB.getRecentHealthChecks
        .mockResolvedValueOnce([createMockHealthCheck({ status: 'healthy' })])
        .mockResolvedValueOnce([createMockHealthCheck({ status: 'unhealthy' })])
        .mockResolvedValueOnce([createMockHealthCheck({ status: 'healthy' })])
    });

    it('should send daily summary successfully', async () => {
      mockSlackWebhookResponse(true);

      const result = await slackIntegration.sendDailySummary();

      expect(result).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        'https://hooks.slack.com/test-webhook',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('Daily Monitoring Summary'),
        })
      );
    });

    it('should calculate service health statistics correctly', async () => {
      mockSlackWebhookResponse(true);

      await slackIntegration.sendDailySummary();

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      const fields = callBody.attachments[0].fields;
      
      const healthyField = fields.find((f: any) => f.title === 'Healthy Services');
      const incidentsField = fields.find((f: any) => f.title === 'Active Incidents');
      const resolvedField = fields.find((f: any) => f.title === 'Resolved Today');
      const uptimeField = fields.find((f: any) => f.title === 'Average Uptime');
      
      expect(healthyField.value).toBe('2/3'); // 2 healthy out of 3
      expect(incidentsField.value).toBe('1'); // From mock dashboard metrics
      expect(resolvedField.value).toBe('3'); // From mock dashboard metrics
      expect(uptimeField.value).toBe('97.00%'); // (99 + 95 + 97) / 3
    });

    it('should use correct color based on service health', async () => {
      mockSlackWebhookResponse(true);

      await slackIntegration.sendDailySummary();

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      
      // Should be warning because not all services are healthy
      expect(callBody.attachments[0].color).toBe('warning');
    });

    it('should show good color when all services healthy', async () => {
      // Mock all services as healthy
      mockMongoDB.getRecentHealthChecks
        .mockReset()
        .mockResolvedValue([createMockHealthCheck({ status: 'healthy' })]);

      mockSlackWebhookResponse(true);

      await slackIntegration.sendDailySummary();

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(callBody.attachments[0].color).toBe('good');
    });

    it('should show danger color when services are unhealthy', async () => {
      // Mock all services as unhealthy
      mockMongoDB.getRecentHealthChecks
        .mockReset()
        .mockResolvedValue([createMockHealthCheck({ status: 'unhealthy' })]);

      mockSlackWebhookResponse(true);

      await slackIntegration.sendDailySummary();

      const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
      expect(callBody.attachments[0].color).toBe('danger');
    });

    it('should return false when no webhook configured', async () => {
      env.NOTIFICATION_WEBHOOK = undefined;

      const result = await slackIntegration.sendDailySummary();

      expect(result).toBe(false);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should handle errors gracefully', async () => {
      (global.fetch as jest.Mock).mockRejectedValue(new Error('Network error'));

      const result = await slackIntegration.sendDailySummary();

      expect(result).toBe(false);
    });
  });

  describe('utility methods', () => {
    describe('formatIncidentType', () => {
      it('should format incident types correctly', () => {
        const testCases = [
          { input: 'health_check_failure', expected: 'Health Check Failure' },
          { input: 'heartbeat_timeout', expected: 'Heartbeat Timeout' },
          { input: 'both', expected: 'Both' },
          { input: 'reported', expected: 'Reported' },
        ];

        testCases.forEach(({ input, expected }) => {
          const result = slackIntegration['formatIncidentType'](input);
          expect(result).toBe(expected);
        });
      });
    });

    describe('formatDuration', () => {
      it('should format durations correctly', () => {
        const testCases = [
          { ms: 30000, expected: '30s' }, // 30 seconds
          { ms: 150000, expected: '2m 30s' }, // 2.5 minutes
          { ms: 3900000, expected: '1h 5m' }, // 1 hour 5 minutes
          { ms: 90000000, expected: '1d 1h' }, // 1 day 1 hour
          { ms: 266400000, expected: '3d 2h' }, // 3 days 2 hours
        ];

        testCases.forEach(({ ms, expected }) => {
          const result = slackIntegration['formatDuration'](ms);
          expect(result).toBe(expected);
        });
      });

      it('should handle zero duration', () => {
        const result = slackIntegration['formatDuration'](0);
        expect(result).toBe('0s');
      });
    });
  });
});
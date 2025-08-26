import { 
  SERVICES,
  getServiceConfig, 
  getActiveServices, 
  validateHeartbeatToken 
} from '../../src/config/services';
import { ServiceConfig } from '../../src/types';

describe('Service Configuration', () => {
  describe('SERVICES constant', () => {
    it('should contain expected service configurations', () => {
      expect(SERVICES).toBeInstanceOf(Array);
      expect(SERVICES.length).toBeGreaterThan(0);

      // Check that all required services are present
      const expectedServices = [
        'mech-queue',
        'mech-indexer', 
        'mech-llm',
        'mech-sequences',
        'mech-storage',
        'mech-reader',
        'mech-evolve',
        'mech-apps'
      ];

      expectedServices.forEach(serviceId => {
        const service = SERVICES.find(s => s.serviceId === serviceId);
        expect(service).toBeDefined();
      });
    });

    it('should have valid service configurations', () => {
      SERVICES.forEach(service => {
        // Required fields
        expect(service.serviceId).toBeTruthy();
        expect(service.serviceName).toBeTruthy();
        expect(service.healthEndpoint).toBeTruthy();
        expect(service.monitoringMode).toMatch(/^(active|passive|hybrid)$/);
        expect(typeof service.checkInterval).toBe('number');
        expect(typeof service.checkTimeout).toBe('number');
        expect(typeof service.heartbeatEnabled).toBe('boolean');
        expect(typeof service.expectedHeartbeatInterval).toBe('number');
        expect(typeof service.heartbeatTimeout).toBe('number');
        expect(service.heartbeatToken).toBeTruthy();
        expect(typeof service.retryCount).toBe('number');
        expect(typeof service.isActive).toBe('boolean');

        // Alert thresholds
        expect(service.alertThresholds).toBeDefined();
        expect(typeof service.alertThresholds.responseTime).toBe('number');
        expect(typeof service.alertThresholds.errorRate).toBe('number');
        expect(typeof service.alertThresholds.heartbeatMissCount).toBe('number');

        // Reasonable values
        expect(service.checkInterval).toBeGreaterThan(0);
        expect(service.checkTimeout).toBeGreaterThan(0);
        expect(service.expectedHeartbeatInterval).toBeGreaterThan(0);
        expect(service.heartbeatTimeout).toBeGreaterThan(0);
        expect(service.retryCount).toBeGreaterThanOrEqual(0);
        expect(service.alertThresholds.responseTime).toBeGreaterThan(0);
        expect(service.alertThresholds.errorRate).toBeGreaterThan(0);
        expect(service.alertThresholds.heartbeatMissCount).toBeGreaterThan(0);

        // Health endpoint should be valid URL
        expect(service.healthEndpoint).toMatch(/^https?:\/\/.+/);
      });
    });

    it('should have unique service IDs', () => {
      const serviceIds = SERVICES.map(s => s.serviceId);
      const uniqueServiceIds = [...new Set(serviceIds)];
      
      expect(serviceIds.length).toBe(uniqueServiceIds.length);
    });

    it('should have unique heartbeat tokens', () => {
      const tokens = SERVICES.map(s => s.heartbeatToken);
      const uniqueTokens = [...new Set(tokens)];
      
      expect(tokens.length).toBe(uniqueTokens.length);
    });
  });

  describe('specific service configurations', () => {
    it('should have correct queue service configuration', () => {
      const queueService = SERVICES.find(s => s.serviceId === 'mech-queue');
      
      expect(queueService).toMatchObject({
        serviceId: 'mech-queue',
        serviceName: 'Queue Service',
        healthEndpoint: 'https://queue.mech.is/health',
        monitoringMode: 'hybrid',
        heartbeatEnabled: true,
        isActive: true,
        notifications: {
          slackChannel: '#mech-queue-alerts'
        }
      });
    });

    it('should have correct LLM service configuration', () => {
      const llmService = SERVICES.find(s => s.serviceId === 'mech-llm');
      
      expect(llmService).toMatchObject({
        serviceId: 'mech-llm',
        serviceName: 'LLM Service',
        healthEndpoint: 'https://llm.mech.is/health',
        monitoringMode: 'passive',
        heartbeatEnabled: true,
        isActive: true,
        checkInterval: 300, // 5 minutes
        checkTimeout: 10000, // 10 seconds
        notifications: {
          slackChannel: '#mech-llm-alerts',
          emails: ['llm-team@mech.ai']
        }
      });
    });

    it('should have services with different monitoring modes', () => {
      const activeServices = SERVICES.filter(s => s.monitoringMode === 'active');
      const passiveServices = SERVICES.filter(s => s.monitoringMode === 'passive');
      const hybridServices = SERVICES.filter(s => s.monitoringMode === 'hybrid');

      expect(activeServices.length).toBeGreaterThan(0);
      expect(passiveServices.length).toBeGreaterThan(0);
      expect(hybridServices.length).toBeGreaterThan(0);
    });

    it('should have services with different alert configurations', () => {
      const servicesWithSlack = SERVICES.filter(s => s.notifications?.slackChannel);
      const servicesWithEmail = SERVICES.filter(s => s.notifications?.emails);
      const servicesWithoutNotifications = SERVICES.filter(s => !s.notifications);

      expect(servicesWithSlack.length).toBeGreaterThan(0);
      expect(servicesWithEmail.length).toBeGreaterThan(0);
      expect(servicesWithoutNotifications.length).toBeGreaterThan(0);
    });
  });

  describe('getServiceConfig', () => {
    it('should return service config for valid service ID', () => {
      const config = getServiceConfig('mech-queue');
      
      expect(config).toBeDefined();
      expect(config?.serviceId).toBe('mech-queue');
      expect(config?.serviceName).toBe('Queue Service');
    });

    it('should return undefined for invalid service ID', () => {
      const config = getServiceConfig('nonexistent-service');
      
      expect(config).toBeUndefined();
    });

    it('should handle empty string', () => {
      const config = getServiceConfig('');
      
      expect(config).toBeUndefined();
    });

    it('should be case sensitive', () => {
      const config = getServiceConfig('MECH-QUEUE');
      
      expect(config).toBeUndefined();
    });

    it('should return correct config for all known services', () => {
      const expectedServices = [
        'mech-queue',
        'mech-indexer',
        'mech-llm', 
        'mech-sequences',
        'mech-storage',
        'mech-reader',
        'mech-evolve',
        'mech-apps'
      ];

      expectedServices.forEach(serviceId => {
        const config = getServiceConfig(serviceId);
        expect(config).toBeDefined();
        expect(config?.serviceId).toBe(serviceId);
      });
    });
  });

  describe('getActiveServices', () => {
    it('should return only active services', () => {
      const activeServices = getActiveServices();
      
      expect(activeServices).toBeInstanceOf(Array);
      activeServices.forEach(service => {
        expect(service.isActive).toBe(true);
      });
    });

    it('should return all services if all are active', () => {
      const allServices = SERVICES;
      const activeServices = getActiveServices();
      
      // All services in the config should be active by default
      expect(activeServices.length).toBe(allServices.length);
    });

    it('should have same properties as original services', () => {
      const activeServices = getActiveServices();
      
      activeServices.forEach(service => {
        const originalService = SERVICES.find(s => s.serviceId === service.serviceId);
        expect(service).toEqual(originalService);
      });
    });

    it('should not modify original services array', () => {
      const originalLength = SERVICES.length;
      const originalFirstService = { ...SERVICES[0] };
      
      const activeServices = getActiveServices();
      activeServices[0].isActive = false; // Modify returned array
      
      expect(SERVICES.length).toBe(originalLength);
      expect(SERVICES[0]).toEqual(originalFirstService);
    });
  });

  describe('validateHeartbeatToken', () => {
    it('should validate correct token for existing service', () => {
      const service = SERVICES[0];
      const isValid = validateHeartbeatToken(service.serviceId, service.heartbeatToken);
      
      expect(isValid).toBe(true);
    });

    it('should reject incorrect token for existing service', () => {
      const service = SERVICES[0];
      const isValid = validateHeartbeatToken(service.serviceId, 'wrong-token');
      
      expect(isValid).toBe(false);
    });

    it('should reject token for non-existent service', () => {
      const isValid = validateHeartbeatToken('nonexistent-service', 'any-token');
      
      expect(isValid).toBe(false);
    });

    it('should validate all service tokens correctly', () => {
      SERVICES.forEach(service => {
        const isValid = validateHeartbeatToken(service.serviceId, service.heartbeatToken);
        expect(isValid).toBe(true);
      });
    });

    it('should be case sensitive for service ID', () => {
      const service = SERVICES[0];
      const isValid = validateHeartbeatToken(
        service.serviceId.toUpperCase(), 
        service.heartbeatToken
      );
      
      expect(isValid).toBe(false);
    });

    it('should be case sensitive for token', () => {
      const service = SERVICES[0];
      const isValid = validateHeartbeatToken(
        service.serviceId, 
        service.heartbeatToken.toUpperCase()
      );
      
      expect(isValid).toBe(false);
    });

    it('should handle empty strings', () => {
      expect(validateHeartbeatToken('', '')).toBe(false);
      expect(validateHeartbeatToken('mech-queue', '')).toBe(false);
      expect(validateHeartbeatToken('', 'valid-token')).toBe(false);
    });
  });

  describe('service configuration validation', () => {
    it('should have reasonable timeout configurations', () => {
      SERVICES.forEach(service => {
        // Heartbeat timeout should be greater than expected interval
        expect(service.heartbeatTimeout).toBeGreaterThan(service.expectedHeartbeatInterval);
        
        // Check timeout should be less than check interval
        expect(service.checkTimeout).toBeLessThan(service.checkInterval * 1000);
        
        // Alert thresholds should be reasonable
        expect(service.alertThresholds.responseTime).toBeLessThan(service.checkTimeout);
        expect(service.alertThresholds.errorRate).toBeLessThan(100);
        expect(service.alertThresholds.heartbeatMissCount).toBeLessThan(10);
      });
    });

    it('should have consistent passive monitoring configuration', () => {
      const passiveServices = SERVICES.filter(s => s.monitoringMode === 'passive');
      
      passiveServices.forEach(service => {
        // Passive services should have heartbeat enabled
        expect(service.heartbeatEnabled).toBe(true);
        
        // Should have longer intervals for passive monitoring
        expect(service.checkInterval).toBeGreaterThanOrEqual(180);
      });
    });

    it('should have valid notification configurations', () => {
      SERVICES.forEach(service => {
        if (service.notifications?.slackChannel) {
          expect(service.notifications.slackChannel).toMatch(/^#.+/);
        }
        
        if (service.notifications?.emails) {
          service.notifications.emails.forEach(email => {
            expect(email).toMatch(/^.+@.+\..+$/);
          });
        }
      });
    });

    it('should have appropriate retry counts for different services', () => {
      SERVICES.forEach(service => {
        expect(service.retryCount).toBeGreaterThanOrEqual(0);
        expect(service.retryCount).toBeLessThanOrEqual(5);
        
        // Critical services might have more retries
        if (service.serviceId === 'mech-llm') {
          expect(service.retryCount).toBeGreaterThanOrEqual(1);
        }
      });
    });
  });

  describe('data integrity', () => {
    it('should not allow modification of service configurations', () => {
      const originalConfig = getServiceConfig('mech-queue');
      if (originalConfig) {
        const modifiedServiceName = 'Modified Service';
        originalConfig.serviceName = modifiedServiceName;
        
        // Getting the config again should return the original value
        const configAgain = getServiceConfig('mech-queue');
        expect(configAgain?.serviceName).toBe('Queue Service');
      }
    });

    it('should maintain configuration consistency across calls', () => {
      const config1 = getServiceConfig('mech-queue');
      const config2 = getServiceConfig('mech-queue');
      
      expect(config1).toEqual(config2);
    });

    it('should maintain active services consistency', () => {
      const activeServices1 = getActiveServices();
      const activeServices2 = getActiveServices();
      
      expect(activeServices1).toEqual(activeServices2);
    });
  });
});
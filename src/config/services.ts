import { ServiceConfig } from '../types';

export const SERVICES: ServiceConfig[] = [
  {
    serviceId: 'mech-queue',
    serviceName: 'Queue Service',
    healthEndpoint: 'https://queue.mech.is/health',
    checkInterval: 180, // 3 minutes
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60, // 1 minute
    heartbeatTimeout: 120, // 2 minutes
    heartbeatToken: 'queue-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2
    },
    notifications: {
      slackChannel: '#mech-queue-alerts'
    }
  },
  {
    serviceId: 'mech-indexer',
    serviceName: 'Indexer Service',
    healthEndpoint: 'https://indexer.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'indexer-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2
    },
  },
  {
    serviceId: 'mech-llm',
    serviceName: 'LLM Service',
    healthEndpoint: 'https://llm.mech.is/health',
    checkInterval: 300, // 5 minutes
    checkTimeout: 10000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 120, // 2 minutes
    heartbeatTimeout: 300, // 5 minutes
    heartbeatToken: 'llm-service-token',
    monitoringMode: 'passive',
    retryCount: 1,
    isActive: true,
    alertThresholds: {
      responseTime: 5000,
      errorRate: 10,
      heartbeatMissCount: 3
    },
    notifications: {
      slackChannel: '#mech-llm-alerts',
      emails: ['llm-team@mech.ai']
    }
  },
  {
    serviceId: 'mech-sequences',
    serviceName: 'Sequences Service',
    healthEndpoint: 'https://sequences.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'sequences-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2
    },
  },
  {
    serviceId: 'mech-storage',
    serviceName: 'Storage Service',
    healthEndpoint: 'https://storage.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'storage-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 3000,
      errorRate: 5,
      heartbeatMissCount: 2
    },
  },
  {
    serviceId: 'mech-reader',
    serviceName: 'Reader Service',
    healthEndpoint: 'https://reader.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'reader-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2
    },
  },
  {
    serviceId: 'mech-evolve',
    serviceName: 'Evolve Service',
    healthEndpoint: 'https://evolve.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'evolve-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2
    },
  },
  {
    serviceId: 'mech-apps',
    serviceName: 'Apps Service',
    healthEndpoint: 'https://apps.mech.is/health',
    checkInterval: 180,
    checkTimeout: 5000,
    heartbeatEnabled: true,
    expectedHeartbeatInterval: 60,
    heartbeatTimeout: 120,
    heartbeatToken: 'apps-service-token',
    monitoringMode: 'hybrid',
    retryCount: 2,
    isActive: true,
    alertThresholds: {
      responseTime: 2000,
      errorRate: 5,
      heartbeatMissCount: 2
    },
    notifications: {
      slackChannel: '#mech-apps-alerts'
    }
  }
];

export function getServiceConfig(serviceId: string): ServiceConfig | undefined {
  return SERVICES.find(s => s.serviceId === serviceId);
}

export function getActiveServices(): ServiceConfig[] {
  return SERVICES.filter(s => s.isActive);
}

export function validateHeartbeatToken(serviceId: string, token: string): boolean {
  const service = getServiceConfig(serviceId);
  return service ? service.heartbeatToken === token : false;
}
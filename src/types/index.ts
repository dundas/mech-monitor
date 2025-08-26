export interface ServiceConfig {
  _id?: string;
  serviceId: string;
  serviceName: string;
  healthEndpoint: string;
  checkInterval: number;
  checkTimeout: number;
  heartbeatEnabled: boolean;
  expectedHeartbeatInterval: number;
  heartbeatTimeout: number;
  heartbeatToken: string;
  monitoringMode: 'active' | 'passive' | 'hybrid';
  retryCount: number;
  isActive: boolean;
  alertThresholds: {
    responseTime: number;
    errorRate: number;
    heartbeatMissCount: number;
  };
  notifications?: {
    webhookUrl?: string;
    emails?: string[];
    slackChannel?: string;
  };
  createdAt?: Date;
  updatedAt?: Date;
}

export interface HealthCheck {
  _id?: string;
  serviceId: string;
  checkType: 'active' | 'heartbeat';
  status: 'healthy' | 'unhealthy' | 'degraded' | 'unknown';
  responseTime: number;
  statusCode?: number;
  errorMessage?: string;
  metadata?: {
    cpu?: number;
    memory?: number;
    activeConnections?: number;
    customMetrics?: Record<string, any>;
  };
  timestamp: Date;
}

export interface Heartbeat {
  _id?: string;
  serviceId: string;
  status: 'healthy' | 'degraded' | 'unhealthy';
  sequence?: number;
  timestamp: Date;
  receivedAt: Date;
  latency: number;
  metrics: {
    cpu: number;
    memory: {
      used: number;
      total: number;
      percentage: number;
    };
    uptime: number;
    requestsPerSecond?: number;
    averageResponseTime?: number;
    errorRate?: number;
    queueDepth?: number;
    activeJobs?: number;
    customMetrics?: Record<string, any>;
  };
  version?: string;
  hostname?: string;
  metadata?: Record<string, any>;
}

export interface HeartbeatTracking {
  _id?: string;
  serviceId: string;
  lastHeartbeat: Date;
  lastHealthCheck: Date;
  missedHeartbeats: number;
  totalHeartbeats: number;
  totalMissed: number;
  status: 'active' | 'delayed' | 'missing' | 'inactive';
  statusChangedAt: Date;
  averageLatency: number;
  uptimePercentage: number;
  lastAlert?: Date;
  metadata: {
    lastKnownVersion?: string;
    lastKnownHost?: string;
    recentErrors?: string[];
  };
}

export interface Incident {
  _id?: string;
  serviceId: string;
  incidentType: 'health_check_failure' | 'heartbeat_timeout' | 'both' | 'reported';
  status: 'open' | 'acknowledged' | 'resolved';
  severity: 'critical' | 'major' | 'minor';
  githubIssueId?: number;
  githubIssueUrl?: string;
  detectedAt: Date;
  detectedBy: 'active_check' | 'heartbeat_monitor' | 'user_report';
  acknowledgedAt?: Date;
  resolvedAt?: Date;
  errorDetails: {
    message: string;
    statusCode?: number;
    failedChecks?: number;
    missedHeartbeats?: number;
    lastSuccessfulCheck?: Date;
    lastHeartbeat?: Date;
    diagnostics?: Record<string, any>;
  };
  resolution?: {
    resolvedBy: 'auto' | 'manual';
    resolutionNotes?: string;
    rootCause?: string;
  };
}

export interface ReportedIssue {
  _id?: string;
  source: 'user' | 'ai_tester' | 'monitor' | 'service_self_report';
  reporterId?: string;
  serviceId?: string;
  title: string;
  description: string;
  severity: 'critical' | 'major' | 'minor' | 'informational';
  category: string;
  githubIssueId?: number;
  githubIssueUrl?: string;
  status: 'new' | 'triaged' | 'in_progress' | 'resolved' | 'closed';
  createdAt: Date;
  updatedAt: Date;
  metadata?: Record<string, any>;
}

export interface HeartbeatRequest {
  serviceId: string;
  token: string;
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  metrics: {
    cpu: number;
    memory: {
      used: number;
      total: number;
      percentage: number;
    };
    uptime: number;
    requestsPerSecond?: number;
    averageResponseTime?: number;
    errorRate?: number;
    queueDepth?: number;
    activeJobs?: number;
    customMetrics?: Record<string, any>;
  };
  version?: string;
  hostname?: string;
  metadata?: Record<string, any>;
}

export interface ServiceStatus {
  serviceId: string;
  serviceName: string;
  overallStatus: 'healthy' | 'degraded' | 'unhealthy' | 'unknown';
  healthCheckStatus?: 'healthy' | 'unhealthy' | 'degraded' | 'unknown';
  heartbeatStatus?: 'active' | 'delayed' | 'missing' | 'inactive';
  lastHealthCheck?: Date;
  lastHeartbeat?: Date;
  responseTime?: number;
  uptimePercentage?: number;
  currentMetrics?: {
    cpu?: number;
    memory?: number;
    errorRate?: number;
  };
  incidents?: Incident[];
}

export interface DashboardData {
  totalServices: number;
  healthyServices: number;
  degradedServices: number;
  unhealthyServices: number;
  activeIncidents: number;
  resolvedIncidentsToday: number;
  averageResponseTime: number;
  overallUptime: number;
  services: ServiceStatus[];
  recentIncidents: Incident[];
}
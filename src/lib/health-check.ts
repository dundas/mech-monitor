import { ServiceConfig, HealthCheck } from '../types';
import { MongoDBClient } from './mongodb';

export class HealthChecker {
  private mongodb: MongoDBClient;

  constructor(mongodb: MongoDBClient) {
    this.mongodb = mongodb;
  }

  async checkService(service: ServiceConfig): Promise<HealthCheck> {
    const startTime = Date.now();
    let status: HealthCheck['status'] = 'unknown';
    let statusCode: number | undefined;
    let errorMessage: string | undefined;
    let responseData: any = null;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), service.checkTimeout);

      const response = await fetch(service.healthEndpoint, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mech-Monitor/1.0'
        }
      });

      clearTimeout(timeout);
      statusCode = response.status;

      if (response.ok) {
        try {
          responseData = await response.json();
          status = this.determineHealthStatus(response.status, responseData);
        } catch {
          // If JSON parsing fails, just use status code
          status = response.status === 200 ? 'healthy' : 'degraded';
        }
      } else {
        status = 'unhealthy';
        errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      }
    } catch (error: any) {
      status = 'unhealthy';
      errorMessage = error.name === 'AbortError' 
        ? `Timeout after ${service.checkTimeout}ms`
        : error.message || 'Unknown error';
    }

    const responseTime = Date.now() - startTime;

    const healthCheck: HealthCheck = {
      serviceId: service.serviceId,
      checkType: 'active',
      status,
      responseTime,
      statusCode,
      errorMessage,
      timestamp: new Date(),
      metadata: responseData?.metrics || responseData?.data || undefined
    };

    // Save to database
    await this.mongodb.saveHealthCheck(healthCheck);

    return healthCheck;
  }

  private determineHealthStatus(statusCode: number, data: any): HealthCheck['status'] {
    // First check HTTP status
    if (statusCode !== 200) {
      return statusCode >= 500 ? 'unhealthy' : 'degraded';
    }

    // Check if response has explicit status field
    if (data?.status) {
      const status = data.status.toLowerCase();
      if (['healthy', 'ok', 'up'].includes(status)) return 'healthy';
      if (['degraded', 'warning'].includes(status)) return 'degraded';
      if (['unhealthy', 'down', 'error'].includes(status)) return 'unhealthy';
    }

    // Check for health indicators
    if (data?.healthy !== undefined) {
      return data.healthy ? 'healthy' : 'unhealthy';
    }

    // Check for error indicators
    if (data?.errors || data?.error) {
      return 'unhealthy';
    }

    // Default to healthy if we got a 200 response
    return 'healthy';
  }

  async checkMultipleServices(services: ServiceConfig[]): Promise<HealthCheck[]> {
    // Check services in parallel with concurrency limit
    const concurrencyLimit = 5;
    const results: HealthCheck[] = [];

    for (let i = 0; i < services.length; i += concurrencyLimit) {
      const batch = services.slice(i, i + concurrencyLimit);
      const batchResults = await Promise.all(
        batch.map(service => this.checkServiceWithRetry(service))
      );
      results.push(...batchResults);
    }

    return results;
  }

  private async checkServiceWithRetry(service: ServiceConfig): Promise<HealthCheck> {
    let lastCheck: HealthCheck | null = null;
    
    for (let attempt = 0; attempt <= service.retryCount; attempt++) {
      lastCheck = await this.checkService(service);
      
      if (lastCheck.status === 'healthy' || attempt === service.retryCount) {
        break;
      }

      // Wait before retry (exponential backoff)
      const waitTime = Math.min(1000 * Math.pow(2, attempt), 5000);
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }

    return lastCheck!;
  }

  async performScheduledChecks(slackIntegration: any) {
    const services = await this.mongodb.getAllServiceConfigs();
    const activeServices = services.filter(s => 
      s.isActive && s.monitoringMode !== 'passive'
    );

    if (activeServices.length === 0) {
      console.log('No active services to check');
      return;
    }

    console.log(`Checking ${activeServices.length} services`);
    const results = await this.checkMultipleServices(activeServices);

    // Process results for incident detection
    for (const result of results) {
      if (result.status === 'unhealthy') {
        await this.handleUnhealthyService(result, slackIntegration);
      }
    }

    return results;
  }

  private async handleUnhealthyService(healthCheck: HealthCheck, slackIntegration: any) {
    // Check if there's already an open incident
    const existingIncident = await this.mongodb.getOpenIncident(healthCheck.serviceId);
    
    if (!existingIncident) {
      // Create new incident
      const service = await this.mongodb.getServiceConfig(healthCheck.serviceId);
      if (!service) return;

      const incident = {
        serviceId: healthCheck.serviceId,
        incidentType: 'health_check_failure' as const,
        status: 'open' as const,
        severity: 'major' as const,
        detectedAt: new Date(),
        detectedBy: 'active_check' as const,
        errorDetails: {
          message: healthCheck.errorMessage || 'Health check failed',
          statusCode: healthCheck.statusCode,
          failedChecks: 1,
          lastSuccessfulCheck: undefined
        }
      };

      await this.mongodb.createIncident(incident);
      console.log(`Created incident for ${healthCheck.serviceId}`);
      
      // Send Slack notification
      if (slackIntegration) {
        await slackIntegration.sendIncidentAlert(incident, service);
      }
    } else {
      // Update existing incident
      const update = {
        errorDetails: {
          ...existingIncident.errorDetails,
          failedChecks: (existingIncident.errorDetails.failedChecks || 0) + 1
        }
      };
      
      if (existingIncident._id) {
        await this.mongodb.updateIncident(existingIncident._id.toString(), update);
      }
    }
  }
}
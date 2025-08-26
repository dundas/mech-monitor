#!/usr/bin/env node

/**
 * Mech Heartbeat SDK v2
 * Uses public endpoint with service tokens instead of Supabase keys
 */

const os = require('os');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { execSync } = require('child_process');

class MechHeartbeatSDK {
  constructor(config = {}) {
    // Load config from environment or provided config
    this.config = {
      // Public endpoint - no Supabase key needed!
      heartbeatUrl: process.env.HEARTBEAT_URL || config.heartbeatUrl || 'https://your-project.supabase.co/functions/v1/heartbeat-ingest',
      serviceId: process.env.SERVICE_ID || config.serviceId,
      serviceName: process.env.SERVICE_NAME || config.serviceName,
      serviceToken: process.env.SERVICE_TOKEN || config.serviceToken, // Simple service token
      healthEndpoint: process.env.HEALTH_ENDPOINT || config.healthEndpoint || 'http://localhost:3000/health',
      interval: parseInt(process.env.HEARTBEAT_INTERVAL || config.interval || '60000'), // 1 minute default
      metadata: config.metadata || {},
      debug: process.env.DEBUG === 'true' || config.debug || false
    };

    // Validate required config
    if (!this.config.heartbeatUrl) {
      throw new Error('HEARTBEAT_URL is required');
    }

    if (!this.config.serviceId) {
      throw new Error('SERVICE_ID is required');
    }

    if (!this.config.serviceToken) {
      throw new Error('SERVICE_TOKEN is required');
    }

    this.isRunning = false;
    this.intervalHandle = null;
    this.startTime = Date.now();
    this.programmaticStop = false;
  }

  /**
   * Get system metrics (same as before)
   */
  getSystemMetrics() {
    try {
      const cpus = os.cpus();
      const totalMemory = os.totalmem();
      const freeMemory = os.freemem();
      const usedMemory = totalMemory - freeMemory;
      const loadAverage = os.loadavg();

      // Calculate CPU usage
      let totalIdle = 0;
      let totalTick = 0;
      cpus.forEach(cpu => {
        for (const type in cpu.times) {
          totalTick += cpu.times[type];
        }
        totalIdle += cpu.times.idle;
      });
      const cpuUsage = 100 - ~~(100 * totalIdle / totalTick);

      return {
        cpu: {
          usage: cpuUsage,
          cores: cpus.length,
          loadAverage: {
            '1m': loadAverage[0],
            '5m': loadAverage[1],
            '15m': loadAverage[2]
          }
        },
        memory: {
          total: totalMemory,
          used: usedMemory,
          free: freeMemory,
          percentage: Math.round((usedMemory / totalMemory) * 100)
        },
        uptime: os.uptime(),
        processUptime: Math.floor((Date.now() - this.startTime) / 1000)
      };
    } catch (error) {
      this.log('Error getting system metrics:', error);
      return null;
    }
  }

  /**
   * Get PM2 metrics if available (same as before)
   */
  getPM2Metrics() {
    try {
      // Check if running under PM2
      if (!process.env.PM2_HOME) {
        return null;
      }

      const pm2Status = execSync('pm2 jlist', { encoding: 'utf-8' });
      const processes = JSON.parse(pm2Status);
      
      // Find this process
      const currentProcess = processes.find(p => 
        p.name === this.config.serviceName || 
        p.pm_id === parseInt(process.env.pm_id)
      );

      if (currentProcess) {
        return {
          pm2: {
            id: currentProcess.pm_id,
            name: currentProcess.name,
            status: currentProcess.pm2_env.status,
            restarts: currentProcess.pm2_env.restart_time,
            cpu: currentProcess.monit.cpu,
            memory: currentProcess.monit.memory,
            instances: currentProcess.pm2_env.instances || 1
          }
        };
      }
    } catch (error) {
      this.log('Error getting PM2 metrics:', error);
    }
    return null;
  }

  /**
   * Check service health endpoint (same as before)
   */
  async checkServiceHealth() {
    return new Promise((resolve) => {
      const url = new URL(this.config.healthEndpoint);
      const client = url.protocol === 'https:' ? https : http;
      
      const startTime = Date.now();
      let isResolved = false;
      
      const timeout = setTimeout(() => {
        if (!isResolved) {
          isResolved = true;
          req.destroy();
          resolve({
            status: 'timeout',
            responseTime: 10000,
            error: 'Health check timeout after 10s'
          });
        }
      }, 10000);

      const req = client.get(this.config.healthEndpoint, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          if (!isResolved) {
            clearTimeout(timeout);
            isResolved = true;
            const responseTime = Date.now() - startTime;
          
            try {
              const healthData = JSON.parse(data);
              resolve({
                status: res.statusCode === 200 ? 'healthy' : 'unhealthy',
                statusCode: res.statusCode,
                responseTime,
                data: healthData
              });
            } catch {
              resolve({
                status: res.statusCode === 200 ? 'healthy' : 'unhealthy',
                statusCode: res.statusCode,
                responseTime
              });
            }
          }
        });
      });

      req.on('error', (error) => {
        if (!isResolved) {
          clearTimeout(timeout);
          isResolved = true;
          resolve({
            status: 'error',
            responseTime: Date.now() - startTime,
            error: error.message
          });
        }
      });

      req.end();
    });
  }

  /**
   * Send heartbeat to PUBLIC endpoint (no Supabase key needed!)
   */
  async sendHeartbeat() {
    try {
      const systemMetrics = this.getSystemMetrics();
      const pm2Metrics = this.getPM2Metrics();
      const healthCheck = await this.checkServiceHealth();

      const heartbeatData = {
        service_id: this.config.serviceId,
        service_name: this.config.serviceName,
        token: this.config.serviceToken, // Simple service token
        timestamp: new Date().toISOString(),
        status: healthCheck.status,
        health_check: healthCheck,
        metrics: {
          ...systemMetrics,
          ...pm2Metrics
        },
        metadata: {
          ...this.config.metadata,
          hostname: os.hostname(),
          platform: os.platform(),
          arch: os.arch(),
          node_version: process.version
        }
      };

      // Send to public endpoint
      const response = await this.makeRequest(this.config.heartbeatUrl, heartbeatData);
      
      if (!response.success) {
        throw new Error(response.error || 'Failed to send heartbeat');
      }

      this.log(`✓ Heartbeat sent for ${this.config.serviceId} - Status: ${healthCheck.status}`);
      return { success: true, data: heartbeatData };

    } catch (error) {
      this.log(`✗ Failed to send heartbeat:`, error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Make HTTP request to public endpoint
   */
  async makeRequest(endpoint, data) {
    return new Promise((resolve) => {
      const url = new URL(endpoint);
      const client = url.protocol === 'https:' ? https : http;
      
      const postData = JSON.stringify(data);
      
      const options = {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      };

      const req = client.request(options, (res) => {
        let responseData = '';
        res.on('data', chunk => responseData += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(responseData);
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({ success: true, data: parsed });
            } else {
              resolve({ 
                success: false, 
                error: parsed.error || `HTTP ${res.statusCode}`,
                statusCode: res.statusCode 
              });
            }
          } catch {
            resolve({ 
              success: false, 
              error: `HTTP ${res.statusCode}: ${responseData}`,
              statusCode: res.statusCode 
            });
          }
        });
      });

      req.on('error', (error) => {
        resolve({ success: false, error: error.message });
      });

      req.write(postData);
      req.end();
    });
  }

  /**
   * Start sending heartbeats
   */
  start() {
    if (this.isRunning) {
      this.log('Heartbeat already running');
      return;
    }

    this.isRunning = true;
    this.log(`Starting heartbeat for ${this.config.serviceId} every ${this.config.interval}ms`);
    this.log(`Using public endpoint: ${this.config.heartbeatUrl}`);

    // Send initial heartbeat
    this.sendHeartbeat();

    // Set up interval
    this.intervalHandle = setInterval(() => {
      this.sendHeartbeat();
    }, this.config.interval);

    // Handle graceful shutdown
    process.on('SIGINT', () => this.stop());
    process.on('SIGTERM', () => this.stop());
  }

  /**
   * Stop sending heartbeats
   */
  async stop() {
    if (!this.isRunning) return;

    this.log('Stopping heartbeat...');
    this.isRunning = false;

    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }

    // Send final heartbeat with shutdown status
    try {
      await this.sendHeartbeat();
    } catch (error) {
      this.log('Error sending final heartbeat:', error);
    }

    // Only exit if not in test environment and not called programmatically
    if (process.env.NODE_ENV !== 'test' && !this.programmaticStop) {
      process.exit(0);
    }
  }

  /**
   * Log helper
   */
  log(...args) {
    if (this.config.debug) {
      console.log(`[${new Date().toISOString()}] [Heartbeat]`, ...args);
    }
  }
}

// Export for use as module
module.exports = MechHeartbeatSDK;

// Run standalone if executed directly
if (require.main === module) {
  // Example configuration - no Supabase keys needed!
  const config = {
    heartbeatUrl: process.env.HEARTBEAT_URL || 'https://your-project.supabase.co/functions/v1/heartbeat-ingest',
    serviceId: process.env.SERVICE_ID,
    serviceName: process.env.SERVICE_NAME,
    serviceToken: process.env.SERVICE_TOKEN, // Simple token like 'dev-token-llms'
    healthEndpoint: process.env.HEALTH_ENDPOINT,
    interval: process.env.HEARTBEAT_INTERVAL,
    debug: true
  };

  const heartbeat = new MechHeartbeatSDK(config);
  heartbeat.start();
}
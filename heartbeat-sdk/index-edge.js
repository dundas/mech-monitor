#!/usr/bin/env node

/**
 * Mech Heartbeat SDK - Edge Function Version
 * Uses the hardcoded Supabase Edge Function endpoint
 * No authentication required - just SERVICE_ID
 */

const os = require('os');
const https = require('https');
const http = require('http');

class MechHeartbeatSDK {
  constructor(config = {}) {
    this.config = {
      // Hardcoded Edge Function endpoint - no configuration needed
      monitorUrl: 'https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat',
      serviceId: process.env.SERVICE_ID || config.serviceId,
      serviceName: process.env.SERVICE_NAME || config.serviceName || process.env.SERVICE_ID,
      healthEndpoint: process.env.HEALTH_ENDPOINT || config.healthEndpoint,
      interval: parseInt(process.env.HEARTBEAT_INTERVAL || config.interval || '60000'), // 1 minute
      debug: process.env.DEBUG === 'true' || config.debug || false
    };

    if (!this.config.serviceId) {
      throw new Error('SERVICE_ID is required (set SERVICE_ID env var or pass serviceId in config)');
    }

    this.isRunning = false;
    this.intervalHandle = null;
    this.startTime = Date.now();
  }

  /**
   * Get system metrics
   */
  getMetrics() {
    const loadAverage = os.loadavg();
    const totalMemory = os.totalmem();
    const freeMemory = os.freemem();
    const usedMemory = totalMemory - freeMemory;

    return {
      cpu: loadAverage[0], // 1 minute load average
      memory: Math.round((usedMemory / totalMemory) * 100), // Memory percentage
      uptime: Math.floor((Date.now() - this.startTime) / 1000), // Process uptime in seconds
      loadAverage: {
        '1m': loadAverage[0],
        '5m': loadAverage[1],
        '15m': loadAverage[2]
      }
    };
  }

  /**
   * Check health endpoint if configured
   */
  async checkHealth() {
    if (!this.config.healthEndpoint) {
      return 'unknown';
    }

    return new Promise((resolve) => {
      try {
        const url = new URL(this.config.healthEndpoint);
        const client = url.protocol === 'https:' ? https : http;
        
        const timeout = setTimeout(() => {
          resolve('timeout');
        }, 5000);

        const req = client.get(this.config.healthEndpoint, (res) => {
          clearTimeout(timeout);
          resolve(res.statusCode === 200 ? 'healthy' : 'unhealthy');
        });

        req.on('error', () => {
          clearTimeout(timeout);
          resolve('error');
        });

        req.end();
      } catch (error) {
        resolve('error');
      }
    });
  }

  /**
   * Send heartbeat to Edge Function
   */
  async sendHeartbeat() {
    try {
      const metrics = this.getMetrics();
      const status = await this.checkHealth();

      const data = {
        service_id: this.config.serviceId,
        service_name: this.config.serviceName,
        timestamp: new Date().toISOString(),
        status: status,
        metrics: metrics,
        hostname: os.hostname()
      };

      await this.send(data);
      this.log(`✓ Heartbeat sent: ${this.config.serviceId} - ${status}`);
      
      return { success: true, status };
    } catch (error) {
      this.log(`✗ Heartbeat failed:`, error.message);
      return { success: false, error: error.message };
    }
  }

  /**
   * Send data to Edge Function
   */
  async send(data) {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify(data);
      const url = new URL(this.config.monitorUrl);
      
      const options = {
        hostname: url.hostname,
        port: 443,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      };

      const req = https.request(options, (res) => {
        let responseData = '';
        res.on('data', chunk => responseData += chunk);
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(responseData);
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${responseData}`));
          }
        });
      });

      req.on('error', reject);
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
    this.log(`Starting heartbeat: ${this.config.serviceId}`);
    this.log(`Endpoint: ${this.config.monitorUrl}`);
    this.log(`Interval: ${this.config.interval}ms`);
    
    // Initial heartbeat
    this.sendHeartbeat();
    
    // Schedule heartbeats
    this.intervalHandle = setInterval(() => {
      this.sendHeartbeat();
    }, this.config.interval);

    // Graceful shutdown
    process.on('SIGINT', () => this.stop());
    process.on('SIGTERM', () => this.stop());
  }

  /**
   * Stop sending heartbeats
   */
  stop() {
    if (!this.isRunning) return;
    
    this.log('Stopping heartbeat...');
    this.isRunning = false;
    
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
    
    // Only exit if not in test environment
    if (process.env.NODE_ENV !== 'test') {
      process.exit(0);
    }
  }

  /**
   * Log helper
   */
  log(...args) {
    if (this.config.debug) {
      console.log(`[Heartbeat]`, ...args);
    }
  }
}

// Export for use as module
module.exports = MechHeartbeatSDK;

// Run if called directly
if (require.main === module) {
  if (!process.env.SERVICE_ID) {
    console.error('Error: SERVICE_ID environment variable is required');
    console.error('Usage: SERVICE_ID=my-service node index-edge.js');
    process.exit(1);
  }

  const sdk = new MechHeartbeatSDK({ debug: true });
  sdk.start();
}
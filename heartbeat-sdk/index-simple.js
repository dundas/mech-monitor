#!/usr/bin/env node

/**
 * Simple Heartbeat SDK - No Authentication
 * Just pings a public endpoint with service info
 */

const os = require('os');
const https = require('https');
const http = require('http');
const { execSync } = require('child_process');

class SimpleHeartbeatSDK {
  constructor(config = {}) {
    this.config = {
      // Hardcoded monitoring endpoint - no configuration needed
      monitorUrl: 'https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat',
      serviceId: process.env.SERVICE_ID || config.serviceId,
      serviceName: process.env.SERVICE_NAME || config.serviceName,
      healthEndpoint: process.env.HEALTH_ENDPOINT || config.healthEndpoint || 'http://localhost:3000/health',
      interval: parseInt(process.env.HEARTBEAT_INTERVAL || config.interval || '60000'), // 1 minute
      debug: process.env.DEBUG === 'true' || config.debug || false
    };

    if (!this.config.serviceId) {
      throw new Error('SERVICE_ID is required');
    }

    this.isRunning = false;
    this.intervalHandle = null;
    this.startTime = Date.now();
  }

  async ping() {
    try {
      // Collect basic metrics
      const metrics = {
        cpu: os.loadavg()[0],
        memory: Math.round((1 - os.freemem() / os.totalmem()) * 100),
        uptime: Math.floor((Date.now() - this.startTime) / 1000)
      };

      // Check health endpoint if configured
      let health = 'unknown';
      if (this.config.healthEndpoint) {
        try {
          const healthCheck = await this.checkHealth();
          health = healthCheck.status;
        } catch (e) {
          health = 'error';
        }
      }

      // Send ping
      const data = {
        service_id: this.config.serviceId,
        service_name: this.config.serviceName,
        timestamp: new Date().toISOString(),
        status: health,
        metrics: metrics,
        hostname: os.hostname()
      };

      await this.send(this.config.monitorUrl, data);
      this.log(`✓ Ping sent: ${this.config.serviceId} - ${health}`);
      
      return { success: true };
    } catch (error) {
      this.log(`✗ Ping failed:`, error.message);
      return { success: false, error: error.message };
    }
  }

  async checkHealth() {
    return new Promise((resolve, reject) => {
      const url = new URL(this.config.healthEndpoint);
      const client = url.protocol === 'https:' ? https : http;
      
      const timeout = setTimeout(() => {
        reject(new Error('Health check timeout'));
      }, 5000);

      client.get(this.config.healthEndpoint, (res) => {
        clearTimeout(timeout);
        resolve({
          status: res.statusCode === 200 ? 'healthy' : 'unhealthy',
          code: res.statusCode
        });
      }).on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
  }

  async send(endpoint, data) {
    return new Promise((resolve, reject) => {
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
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve();
        } else {
          reject(new Error(`HTTP ${res.statusCode}`));
        }
      });

      req.on('error', reject);
      req.write(postData);
      req.end();
    });
  }

  start() {
    if (this.isRunning) return;
    
    this.isRunning = true;
    this.log(`Starting heartbeat: ${this.config.serviceId}`);
    
    // Initial ping
    this.ping();
    
    // Schedule pings
    this.intervalHandle = setInterval(() => {
      this.ping();
    }, this.config.interval);

    // Graceful shutdown
    process.on('SIGINT', () => this.stop());
    process.on('SIGTERM', () => this.stop());
  }

  stop() {
    if (!this.isRunning) return;
    
    this.log('Stopping heartbeat...');
    this.isRunning = false;
    
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
    }
    
    if (process.env.NODE_ENV !== 'test') {
      process.exit(0);
    }
  }

  log(...args) {
    if (this.config.debug) {
      console.log(`[Heartbeat]`, ...args);
    }
  }
}

module.exports = SimpleHeartbeatSDK;

// Run if called directly
if (require.main === module) {
  const sdk = new SimpleHeartbeatSDK();
  sdk.start();
}
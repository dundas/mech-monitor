module.exports = {
  apps: [{
    name: 'mech-monitor',
    script: './src/monitor.js',
    
    // Cluster mode for high availability
    instances: 2,
    exec_mode: 'cluster',
    
    // Auto-restart configuration
    autorestart: true,
    watch: false,
    max_memory_restart: '500M',
    
    // Restart limits
    max_restarts: 10,
    min_uptime: '10s',
    restart_delay: 4000,
    
    // Logging
    error_file: './logs/error.log',
    out_file: './logs/out.log',
    log_file: './logs/combined.log',
    time: true,
    merge_logs: true,
    
    // Environment variables
    env: {
      NODE_ENV: 'production',
      PORT: 3000
    },
    env_development: {
      NODE_ENV: 'development',
      PORT: 3000
    },
    
    // Graceful shutdown
    kill_timeout: 5000,
    listen_timeout: 3000,
    
    // Health check
    instance_var: 'INSTANCE_ID',
    
    // Monitoring
    monitoring: true,
    
    // Cluster options
    wait_ready: true,
    
    // Error handling
    min_uptime: 10000,
    max_restarts: 10,
    
    // PM2+ monitoring (optional)
    pmx: true
  }],

  // Deploy configuration for Vultr
  deploy: {
    production: {
      user: 'root',
      host: process.env.VULTR_HOST || 'your-vultr-ip',
      ref: 'origin/main',
      repo: 'git@github.com:your-org/mech-monitor.git',
      path: '/opt/mech-monitor',
      'pre-deploy': 'git fetch --all',
      'post-deploy': 'npm install && pm2 reload ecosystem.config.js --env production',
      'pre-deploy-local': 'echo "Deploying mech-monitor to production server"'
    }
  }
};
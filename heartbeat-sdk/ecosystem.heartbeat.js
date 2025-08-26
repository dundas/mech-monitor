/**
 * PM2 Configuration for Heartbeat Monitoring
 * 
 * Usage:
 * 1. Copy this file to your service directory
 * 2. Update the SERVICE_ID and SERVICE_NAME
 * 3. Add to your main ecosystem.config.js or run separately:
 *    pm2 start ecosystem.heartbeat.js
 */

module.exports = {
  apps: [
    {
      name: 'heartbeat-monitor',
      script: 'npx',
      args: '@mech/heartbeat-sdk',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '50M',
      
      // Environment variables
      env: {
        // Required: Supabase configuration
        SUPABASE_URL: process.env.SUPABASE_URL || 'https://your-project.supabase.co',
        SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || 'your-anon-key',
        
        // Required: Service identification
        SERVICE_ID: process.env.SERVICE_ID || 'your-service-id',
        SERVICE_NAME: process.env.SERVICE_NAME || 'Your Service Name',
        
        // Optional: Health check endpoint
        HEALTH_ENDPOINT: process.env.HEALTH_ENDPOINT || 'http://localhost:3000/health',
        
        // Optional: Heartbeat interval (milliseconds)
        HEARTBEAT_INTERVAL: process.env.HEARTBEAT_INTERVAL || '60000', // 1 minute
        
        // Optional: Debug mode
        DEBUG: process.env.DEBUG || 'false'
      },
      
      // PM2 Plus integration (optional)
      pmx: false,
      
      // Restart configuration
      min_uptime: '10s',
      max_restarts: 10,
      restart_delay: 4000,
      
      // Logging
      error_file: './logs/heartbeat-error.log',
      out_file: './logs/heartbeat-out.log',
      log_file: './logs/heartbeat-combined.log',
      time: true,
      
      // Graceful shutdown
      kill_timeout: 3000,
      
      // Don't merge logs with main app
      merge_logs: false,
      
      // Cron restart (optional - restart every day at 3 AM to prevent memory leaks)
      cron_restart: '0 3 * * *'
    }
  ]
}
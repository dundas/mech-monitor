# Mech Heartbeat SDK

A lightweight heartbeat monitoring SDK for PM2-managed services that reports to Supabase.

## Features

- 🚀 **Lightweight**: Minimal resource usage (~50MB memory)
- 📊 **System Metrics**: CPU, memory, load average monitoring
- 🔄 **PM2 Integration**: Automatic PM2 metrics collection
- 🏥 **Health Checks**: Active endpoint monitoring
- 💾 **Supabase Backend**: Reliable cloud storage
- 🔔 **Auto-recovery**: Automatic restart on failure
- 📝 **Easy Setup**: One-command installation

## Quick Start

### 1. Install the SDK

```bash
# Install globally (recommended)
npm install -g @mech/heartbeat-sdk

# Or install locally in your service
npm install @mech/heartbeat-sdk --save
```

### 2. Automated Installation (Recommended)

Run the installation script in your service directory:

```bash
curl -sSL https://raw.githubusercontent.com/your-org/mech-monitor/main/heartbeat-sdk/install.sh | bash
```

Or if you've cloned the repository:

```bash
chmod +x /path/to/mech-monitor/heartbeat-sdk/install.sh
/path/to/mech-monitor/heartbeat-sdk/install.sh
```

The installer will:
- Check prerequisites (Node.js, PM2)
- Install the SDK
- Configure your service
- Test the connection
- Start monitoring with PM2

### 3. Manual Configuration

If you prefer manual setup:

#### Create configuration file

Create `.env.heartbeat`:

```env
# Supabase Configuration
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key

# Service Configuration
SERVICE_ID=mech-llms
SERVICE_NAME=LLM Service
HEALTH_ENDPOINT=http://localhost:3000/health
HEARTBEAT_INTERVAL=60000

# Debug mode
DEBUG=false
```

#### Create PM2 configuration

Create `ecosystem.heartbeat.js`:

```javascript
module.exports = {
  apps: [{
    name: 'heartbeat-monitor',
    script: '@mech/heartbeat-sdk',
    env_file: './.env.heartbeat'
  }]
}
```

#### Start monitoring

```bash
pm2 start ecosystem.heartbeat.js
pm2 save
```

## Usage Examples

### Standalone Usage

```javascript
const MechHeartbeatSDK = require('@mech/heartbeat-sdk');

const heartbeat = new MechHeartbeatSDK({
  supabaseUrl: 'https://your-project.supabase.co',
  supabaseAnonKey: 'your-anon-key',
  serviceId: 'mech-llms',
  serviceName: 'LLM Service',
  healthEndpoint: 'http://localhost:3000/health',
  interval: 60000 // 1 minute
});

// Start sending heartbeats
heartbeat.start();

// Stop sending heartbeats
// heartbeat.stop();
```

### Integration with Existing PM2 App

Add to your existing `ecosystem.config.js`:

```javascript
module.exports = {
  apps: [
    {
      // Your main application
      name: 'mech-llms',
      script: './server.js',
      // ... your app config
    },
    {
      // Heartbeat monitor
      name: 'heartbeat-mech-llms',
      script: '@mech/heartbeat-sdk',
      env: {
        SUPABASE_URL: 'https://your-project.supabase.co',
        SUPABASE_ANON_KEY: 'your-anon-key',
        SERVICE_ID: 'mech-llms',
        SERVICE_NAME: 'LLM Service',
        HEALTH_ENDPOINT: 'http://localhost:3000/health',
        HEARTBEAT_INTERVAL: '60000'
      }
    }
  ]
}
```

### Custom Health Endpoint

Your service should expose a health endpoint that returns:

```javascript
// Express example
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    service: 'mech-llms',
    metrics: {
      requests: requestCount,
      errors: errorCount,
      responseTime: avgResponseTime
    }
  });
});
```

## Configuration Options

| Option | Environment Variable | Description | Default |
|--------|---------------------|-------------|---------|
| `supabaseUrl` | `SUPABASE_URL` | Your Supabase project URL | Required |
| `supabaseAnonKey` | `SUPABASE_ANON_KEY` | Your Supabase anon key | Required |
| `serviceId` | `SERVICE_ID` | Unique service identifier | Required |
| `serviceName` | `SERVICE_NAME` | Human-readable service name | Required |
| `healthEndpoint` | `HEALTH_ENDPOINT` | Service health check URL | `http://localhost:3000/health` |
| `interval` | `HEARTBEAT_INTERVAL` | Heartbeat interval (ms) | `60000` |
| `debug` | `DEBUG` | Enable debug logging | `false` |

## Metrics Collected

The SDK automatically collects:

### System Metrics
- CPU usage percentage
- Memory usage (used, free, percentage)
- Load average (1m, 5m, 15m)
- System uptime
- Process uptime

### PM2 Metrics (if available)
- PM2 process ID
- Process status
- Restart count
- CPU usage
- Memory usage
- Instance count

### Health Check Metrics
- Endpoint status code
- Response time
- Service-specific metrics (if provided)

## Monitoring Commands

```bash
# View heartbeat logs
pm2 logs heartbeat-monitor

# Check status
pm2 status heartbeat-monitor

# Restart heartbeat
pm2 restart heartbeat-monitor

# Stop heartbeat
pm2 stop heartbeat-monitor

# Monitor in real-time
pm2 monit
```

## Troubleshooting

### Heartbeat not sending

1. Check PM2 status:
```bash
pm2 status
```

2. Check logs for errors:
```bash
pm2 logs heartbeat-monitor --err
```

3. Verify Supabase credentials:
```bash
node -e "require('@mech/heartbeat-sdk').test()"
```

### High memory usage

The SDK is designed to use minimal memory (~50MB). If usage is higher:

1. Check for memory leaks in health endpoint
2. Restart the heartbeat process:
```bash
pm2 restart heartbeat-monitor
```

3. Enable daily auto-restart in PM2 config:
```javascript
cron_restart: '0 3 * * *'
```

### Connection errors

1. Verify network connectivity to Supabase
2. Check firewall rules
3. Ensure Supabase project is active
4. Verify API keys are correct

## Database Schema

The SDK expects the following Supabase tables:

```sql
-- Services table
CREATE TABLE services (
  service_id VARCHAR(100) PRIMARY KEY,
  service_name VARCHAR(255),
  health_endpoint VARCHAR(500),
  timeout_threshold_seconds INT DEFAULT 300,
  is_active BOOLEAN DEFAULT true
);

-- Heartbeats table
CREATE TABLE heartbeats (
  id UUID PRIMARY KEY,
  service_id VARCHAR(100),
  timestamp TIMESTAMPTZ,
  status VARCHAR(50),
  health_check JSONB,
  metrics JSONB,
  metadata JSONB
);
```

## Security

- Never commit `.env.heartbeat` to version control
- Use environment variables in production
- Rotate Supabase keys regularly
- Use RLS policies in Supabase for additional security

## Support

For issues or questions:
- Create an issue on GitHub
- Check the logs: `pm2 logs heartbeat-monitor`
- Run diagnostic: `npx @mech/heartbeat-sdk --diagnose`

## License

MIT
# Mech Monitor - Supabase Edition

A modern, scalable monitoring solution using Supabase as the backend with lightweight heartbeat SDK for PM2-managed services.

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Service Machines                         │
│  ┌─────────────────────────────────────────────────────┐    │
│  │  Service 1 (PM2)                                    │    │
│  │  ├── Main Process                                   │    │
│  │  └── Heartbeat SDK (sends every 60s) ──────┐       │    │
│  └─────────────────────────────────────────────│───────┘    │
│  ┌─────────────────────────────────────────────│───────┐    │
│  │  Service 2 (PM2)                            │       │    │
│  │  ├── Main Process                           ▼       │    │
│  │  └── Heartbeat SDK ──────────────► SUPABASE        │    │
│  └─────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────┘

                              ┌─────────────────────┐
                              │     SUPABASE        │
                              │                     │
                              │  ┌───────────────┐  │
                              │  │   Database    │  │
                              │  │  - heartbeats │  │
                              │  │  - services   │  │
                              │  │  - incidents  │  │
                              │  └───────────────┘  │
                              │                     │
                              │  ┌───────────────┐  │
                              │  │ Edge Function │  │
                              │  │ health-monitor│  │
                              │  │ (runs on cron)│  │
                              │  └───────────────┘  │
                              │                     │
                              │  ┌───────────────┐  │
                              │  │   Cron Jobs   │  │
                              │  │  - Every 1min │  │
                              │  │  - Cleanup    │  │
                              │  └───────────────┘  │
                              └──────────┬──────────┘
                                        │
                                        ▼
                              ┌─────────────────────┐
                              │   Slack Alerts      │
                              └─────────────────────┘
```

## 🚀 Quick Start

### 1. Set up Supabase

#### Create a new Supabase project
1. Go to [supabase.com](https://supabase.com)
2. Create a new project
3. Note your project URL and anon key

#### Run database migrations
```sql
-- In Supabase SQL Editor, run:
-- 1. First migration (tables)
/supabase/migrations/001_monitoring_tables.sql

-- 2. Second migration (cron jobs)
/supabase/migrations/002_cron_jobs.sql
```

#### Deploy Edge Function
```bash
# Install Supabase CLI
npm install -g supabase

# Login to Supabase
supabase login

# Deploy the health monitor function
supabase functions deploy health-monitor \
  --project-ref your-project-ref
```

### 2. Initialize Services

```bash
# Run the setup script
node scripts/setup-services.js

# This will:
# - Connect to your Supabase instance
# - Add all default Mech services
# - Configure monitoring parameters
```

### 3. Install Heartbeat SDK on Each Service

#### Option A: Automated Installation (Recommended)

On each service machine:
```bash
# Download and run installer
curl -sSL https://raw.githubusercontent.com/your-org/mech-monitor/main/heartbeat-sdk/install.sh | bash

# Or if you have the repo cloned:
chmod +x /path/to/mech-monitor/heartbeat-sdk/install.sh
/path/to/mech-monitor/heartbeat-sdk/install.sh
```

The installer will:
- Install the SDK
- Configure your service
- Test the connection
- Start monitoring with PM2

#### Option B: Manual Installation

```bash
# Install SDK globally
npm install -g @mech/heartbeat-sdk

# Create configuration
cat > ecosystem.heartbeat.js << EOF
module.exports = {
  apps: [{
    name: 'heartbeat-your-service',
    script: '@mech/heartbeat-sdk',
    env: {
      SUPABASE_URL: 'https://your-project.supabase.co',
      SUPABASE_ANON_KEY: 'your-anon-key',
      SERVICE_ID: 'your-service-id',
      SERVICE_NAME: 'Your Service Name',
      HEALTH_ENDPOINT: 'http://localhost:3000/health',
      HEARTBEAT_INTERVAL: '60000'
    }
  }]
}
EOF

# Start with PM2
pm2 start ecosystem.heartbeat.js
pm2 save
```

## 📊 Monitoring Dashboard

### View in Supabase Dashboard
1. Go to your Supabase project
2. Navigate to Table Editor
3. View `service_status` for current status
4. View `incidents` for active issues

### SQL Queries for Monitoring

```sql
-- Current service status
SELECT * FROM service_status;

-- Recent incidents
SELECT * FROM incidents 
WHERE detected_at > NOW() - INTERVAL '24 hours'
ORDER BY detected_at DESC;

-- Service uptime (last 24h)
WITH service_heartbeats AS (
  SELECT 
    service_id,
    COUNT(*) as total_heartbeats,
    COUNT(CASE WHEN status = 'healthy' THEN 1 END) as healthy_heartbeats
  FROM heartbeats
  WHERE timestamp > NOW() - INTERVAL '24 hours'
  GROUP BY service_id
)
SELECT 
  s.service_name,
  sh.healthy_heartbeats::float / sh.total_heartbeats * 100 as uptime_percentage
FROM service_heartbeats sh
JOIN services s ON s.service_id = sh.service_id;
```

## 🔧 Configuration

### Service Configuration

Each service in the `services` table has:

| Field | Description | Default |
|-------|-------------|---------|
| `service_id` | Unique identifier | Required |
| `service_name` | Display name | Required |
| `health_endpoint` | URL for health checks | Optional |
| `expected_interval_seconds` | Expected heartbeat interval | 60 |
| `timeout_threshold_seconds` | When to consider timeout | 300 |
| `is_active` | Enable/disable monitoring | true |
| `alert_channels` | Where to send alerts | `{slack: true}` |

### Heartbeat SDK Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `SUPABASE_URL` | Your Supabase project URL | Yes |
| `SUPABASE_ANON_KEY` | Your Supabase anon key | Yes |
| `SERVICE_ID` | Unique service identifier | Yes |
| `SERVICE_NAME` | Human-readable name | Yes |
| `HEALTH_ENDPOINT` | Service health check URL | No |
| `HEARTBEAT_INTERVAL` | Interval in milliseconds | No (60000) |
| `DEBUG` | Enable debug logging | No (false) |

## 🔔 Alerts

### Slack Integration

1. Create a Slack webhook URL
2. Set environment variable in Edge Function:
```bash
supabase secrets set SLACK_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/URL
```

### Alert Types

- **Heartbeat Timeout**: No heartbeat received within threshold
- **Health Check Failure**: Endpoint returns unhealthy status
- **High Error Rate**: Error rate exceeds threshold
- **Service Recovery**: Automatic resolution when service recovers

## 📈 Metrics Collected

### System Metrics
- CPU usage and load average
- Memory usage (used, free, percentage)
- System and process uptime

### PM2 Metrics
- Process status and restart count
- CPU and memory per process
- Instance count for clustered apps

### Health Check Metrics
- HTTP status codes
- Response times
- Custom service metrics

## 🛠️ Maintenance

### Pause Monitoring (for maintenance)
```sql
SELECT pause_monitoring();
```

### Resume Monitoring
```sql
SELECT resume_monitoring();
```

### View Scheduled Jobs
```sql
SELECT * FROM list_monitoring_jobs();
```

### Manual Cleanup
```sql
-- Remove heartbeats older than 30 days
SELECT cleanup_old_heartbeats();
```

## 🚨 Troubleshooting

### Service Not Reporting

1. Check PM2 status:
```bash
pm2 status heartbeat-your-service
pm2 logs heartbeat-your-service
```

2. Test connection manually:
```bash
node -e "
const SDK = require('@mech/heartbeat-sdk');
const sdk = new SDK({
  supabaseUrl: 'YOUR_URL',
  supabaseAnonKey: 'YOUR_KEY',
  serviceId: 'test',
  serviceName: 'Test',
  debug: true
});
sdk.sendHeartbeat().then(console.log);
"
```

3. Check Supabase logs:
```sql
SELECT * FROM heartbeats 
WHERE service_id = 'your-service-id'
ORDER BY timestamp DESC
LIMIT 10;
```

### Edge Function Not Running

1. Check function logs:
```bash
supabase functions logs health-monitor
```

2. Test function manually:
```bash
curl -X POST https://your-project.supabase.co/functions/v1/health-monitor \
  -H "Authorization: Bearer YOUR_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{"trigger": "manual"}'
```

### Incidents Not Resolving

Check auto-resolution is working:
```sql
-- Manually resolve incidents
UPDATE incidents 
SET status = 'resolved', resolved_at = NOW()
WHERE service_id = 'your-service-id' AND status = 'open';
```

## 🎯 Best Practices

1. **Set Appropriate Timeouts**: Don't set timeouts too low to avoid false positives
2. **Use Health Endpoints**: Implement proper health endpoints in your services
3. **Monitor the Monitor**: Set up external monitoring for Supabase
4. **Regular Cleanup**: Ensure cleanup jobs are running to manage data growth
5. **Test Alerts**: Periodically test that alerts are working

## 📦 Project Structure

```
mech-monitor/
├── heartbeat-sdk/          # Lightweight SDK for services
│   ├── index.js           # Main SDK code
│   ├── package.json       # SDK package definition
│   ├── install.sh         # Automated installer
│   ├── ecosystem.heartbeat.js  # PM2 configuration template
│   └── README.md          # SDK documentation
├── supabase/
│   ├── migrations/        # Database setup
│   │   ├── 001_monitoring_tables.sql
│   │   └── 002_cron_jobs.sql
│   └── functions/
│       └── health-monitor/  # Edge function
│           └── index.ts
├── scripts/
│   └── setup-services.js  # Service initialization
└── README-SUPABASE.md    # This file
```

## 🔐 Security

- Use Row Level Security (RLS) in Supabase
- Rotate API keys regularly
- Use service role keys only for Edge Functions
- Never expose service role keys to clients
- Implement rate limiting on heartbeat endpoints

## 📝 License

MIT
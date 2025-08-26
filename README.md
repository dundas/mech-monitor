# Mech Monitor Service

A robust Node.js monitoring service for the Mech AI platform that tracks service health, processes heartbeats, and sends Slack alerts when issues are detected.

## Features

- **Bidirectional Monitoring**: Active health checks + passive heartbeat monitoring
- **High Availability**: PM2 cluster mode with auto-restart
- **Multi-Layer Resilience**: Docker + PM2 + systemd + watchdog
- **Slack Notifications**: Real-time alerts for incidents and resolutions
- **MongoDB Integration**: Persistent storage of metrics and incidents
- **Health Endpoints**: RESTful API for status monitoring
- **Auto-Cleanup**: Automatic removal of old data (7-day retention)

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                   Mech Services                      │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐          │
│  │  LLMs    │  │ Indexer  │  │ Reader   │          │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘          │
│       │             │             │                  │
│       └─────────────┼─────────────┘                  │
│                     │                                │
│              Heartbeats (HTTP POST)                  │
└─────────────────────┼─────────────────────────────┘
                      ▼
┌─────────────────────────────────────────────────────┐
│              Mech Monitor (Vultr VPS)               │
│  ┌────────────────────────────────────────────┐     │
│  │            PM2 Cluster (2 instances)       │     │
│  │  ┌──────────────┐  ┌──────────────┐      │     │
│  │  │  Instance 1  │  │  Instance 2  │      │     │
│  │  └──────────────┘  └──────────────┘      │     │
│  └────────────────────────────────────────────┘     │
│                     │                                │
│              Health Checks (GET)                     │
│                     ▼                                │
│              MongoDB Atlas                           │
│                     │                                │
│              Slack Webhooks                          │
└─────────────────────────────────────────────────────┘
```

## Installation

### Prerequisites

- Node.js 18+
- MongoDB Atlas account
- Slack webhook URL
- Vultr VPS (or any Linux server)
- Docker (optional)
- PM2 (for production)

### Local Development

1. Clone the repository:
```bash
git clone https://github.com/your-org/mech-monitor.git
cd mech-monitor
```

2. Install dependencies:
```bash
npm install
```

3. Copy environment variables:
```bash
cp .env.example .env
# Edit .env with your configuration
```

4. Run in development mode:
```bash
npm run dev
```

### Production Deployment (Vultr)

1. Set environment variables:
```bash
export VULTR_HOST=your-vultr-ip
```

2. Deploy to Vultr:
```bash
chmod +x deploy/deploy-to-vultr.sh
./deploy/deploy-to-vultr.sh production
```

### Docker Deployment

1. Build and run with Docker Compose:
```bash
docker-compose up -d
```

2. Check logs:
```bash
docker-compose logs -f
```

### PM2 Deployment

1. Start with PM2:
```bash
npm run start:pm2
```

2. Monitor with PM2:
```bash
npm run monitor
```

3. View logs:
```bash
npm run logs
```

## Configuration

### Service Configuration

Add services to monitor by creating entries in MongoDB:

```javascript
{
  serviceId: "mech-llms",
  serviceName: "LLM Service",
  healthEndpoint: "https://llm.mech.is/health",
  isActive: true,
  checkInterval: 60000,
  checkTimeout: 10000,
  heartbeatEnabled: true,
  expectedHeartbeatInterval: 60,
  heartbeatTimeout: 300,
  alertThresholds: {
    errorRate: 5,
    responseTime: 5000,
    heartbeatMissCount: 3
  }
}
```

### Heartbeat Integration

Services should send heartbeats to the monitor:

```javascript
// Example heartbeat from a service
const sendHeartbeat = async () => {
  await fetch('http://monitor.mech.is:3000/heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'mech-llms',
      status: 'healthy',
      token: process.env.MONITOR_TOKEN,
      metrics: {
        cpu: 45.2,
        memory: {
          used: 512000000,
          total: 1024000000,
          percentage: 50
        },
        requests: 1000,
        errorRate: 0.1,
        averageResponseTime: 250
      }
    })
  });
};

// Send heartbeat every minute
setInterval(sendHeartbeat, 60000);
```

## API Endpoints

### Health Check
```
GET /health
```
Returns monitor service health status.

### Service Status
```
GET /status
```
Returns status of all monitored services.

### Heartbeat
```
POST /heartbeat
```
Receives heartbeat from services.

## Monitoring the Monitor

Multiple layers ensure the monitor stays operational:

1. **PM2**: Process management with auto-restart
2. **Docker**: Container restart policy
3. **Systemd**: System service management
4. **Watchdog**: External script monitoring
5. **UptimeRobot**: External monitoring service

## Troubleshooting

### Check PM2 Status
```bash
pm2 status
pm2 logs mech-monitor
```

### Check Docker Status
```bash
docker-compose ps
docker-compose logs --tail=50
```

### Check MongoDB Connection
```bash
mongosh $MONGODB_URI --eval "db.adminCommand('ping')"
```

### Test Health Endpoint
```bash
curl http://localhost:3000/health | jq .
```

### View Watchdog Logs
```bash
tail -f /var/log/mech-monitor-watchdog.log
```

## Maintenance

### Clean Up Old Data
Old monitoring data is automatically cleaned up daily. To manually clean:

```bash
# Connect to MongoDB and run
db.healthchecks.deleteMany({ 
  timestamp: { $lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } 
})
```

### Backup Configuration
```bash
# Backup PM2 configuration
pm2 save

# Export service configurations
mongoexport --uri=$MONGODB_URI --collection=serviceconfigs --out=services-backup.json
```

## Security

- Use strong, unique tokens for each service
- Restrict MongoDB access with IP allowlisting
- Use HTTPS for production endpoints
- Rotate tokens regularly
- Monitor access logs for anomalies

## License

MIT
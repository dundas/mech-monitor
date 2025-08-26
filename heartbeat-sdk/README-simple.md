# Mech Heartbeat SDK (Simple Version)

A zero-configuration heartbeat monitoring SDK with hardcoded endpoint. Just set SERVICE_ID and go!

## Installation

```bash
npm install ./heartbeat-sdk
```

## Usage

### Minimal Setup (Required)

```bash
# Only SERVICE_ID is required
SERVICE_ID=my-service node node_modules/@mech/heartbeat-sdk/index-edge.js
```

### With PM2

```javascript
// ecosystem.config.js
module.exports = {
  apps: [{
    name: 'my-service-heartbeat',
    script: './heartbeat-sdk/index-edge.js',
    env: {
      SERVICE_ID: 'my-service',
      DEBUG: 'true'  // optional: see heartbeat logs
    }
  }]
};
```

### As a Module

```javascript
const HeartbeatSDK = require('./heartbeat-sdk/index-edge.js');

const heartbeat = new HeartbeatSDK({
  serviceId: 'my-service'  // only this is required
});

heartbeat.start();
```

## Environment Variables

- **SERVICE_ID** (required) - Unique identifier for your service
- **SERVICE_NAME** (optional) - Human-readable name (defaults to SERVICE_ID)
- **HEALTH_ENDPOINT** (optional) - URL to check service health
- **HEARTBEAT_INTERVAL** (optional) - Milliseconds between heartbeats (default: 60000)
- **DEBUG** (optional) - Set to 'true' for logging

## What Gets Sent

Every heartbeat includes:
- Service ID and name
- CPU load average
- Memory usage percentage
- Process uptime
- Health status (if endpoint configured)
- Hostname

## Monitoring Endpoint

The SDK automatically sends to:
```
https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat
```

No authentication or API keys needed!

## Check Your Heartbeats

View the latest heartbeats:
```bash
curl "https://vpltmayuictwxjqptena.supabase.co/rest/v1/heartbeats?service_id=eq.my-service&limit=5&order=timestamp.desc" \
  -H "apikey: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZwbHRtYXl1aWN0d3hqcXB0ZW5hIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTYyMDY2NTQsImV4cCI6MjA3MTc4MjY1NH0.CdykTFXY9ovQc_zUjC2MlI14N-FyhoCggzLZYDW0JHQ"
```

## Quick Test

```bash
# Test it works
SERVICE_ID=test-$(date +%s) DEBUG=true node ./heartbeat-sdk/index-edge.js
```

You should see:
```
[Heartbeat] Starting heartbeat: test-1234567890
[Heartbeat] Endpoint: https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat
[Heartbeat] ✓ Heartbeat sent: test-1234567890 - unknown
```
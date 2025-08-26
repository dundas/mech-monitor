# Deploy Heartbeat Function to Supabase

## Quick Deploy Steps

### 1. Get Your Access Token
Go to: https://supabase.com/dashboard/account/tokens
- Click "Generate New Token"
- Give it a name like "CLI Deploy"
- Copy the token

### 2. Set the Token
```bash
export SUPABASE_ACCESS_TOKEN=your-token-here
```

### 3. Deploy the Function
```bash
# Your project ref from .env
PROJECT_REF=vpltmayuictwxjqptena

# Deploy
supabase functions deploy heartbeat --project-ref $PROJECT_REF --no-verify-jwt
```

### 4. Test the Endpoint
```bash
# Test with curl
curl -X POST https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat \
  -H 'Content-Type: application/json' \
  -d '{"service_id": "test-service", "status": "healthy"}'
```

## Alternative: Deploy via Dashboard

1. Go to: https://supabase.com/dashboard/project/vpltmayuictwxjqptena/functions
2. Click "New Function"
3. Name: `heartbeat`
4. Copy the code from `supabase/functions/heartbeat/index.ts`
5. Click "Deploy"

## Update Services to Use the Endpoint

Once deployed, update each service to use:
```bash
MONITOR_URL=https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat
SERVICE_ID=your-service-id
```
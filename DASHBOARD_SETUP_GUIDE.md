# Supabase Dashboard Setup Guide

Since the Supabase CLI is experiencing issues, here's how to set everything up manually via the dashboard.

## Step 1: Create Tables via SQL Editor

1. **Go to your project dashboard:**
   https://supabase.com/dashboard/project/vpltmayuictwxjqptena

2. **Navigate to SQL Editor:**
   - In the left sidebar, click on "SQL Editor"
   - Click "New query" button

3. **Create the heartbeats table:**
   Copy and paste this SQL:

```sql
-- Create heartbeats table
CREATE TABLE IF NOT EXISTS heartbeats (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  service_id VARCHAR(100) NOT NULL,
  service_name VARCHAR(255),
  timestamp TIMESTAMPTZ DEFAULT NOW(),
  status VARCHAR(50),
  metrics JSONB,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_heartbeats_service_id ON heartbeats(service_id);
CREATE INDEX IF NOT EXISTS idx_heartbeats_timestamp ON heartbeats(timestamp DESC);

-- Enable Row Level Security (but allow all for now since it's internal)
ALTER TABLE heartbeats ENABLE ROW LEVEL SECURITY;

-- Create a policy to allow inserts (for the Edge Function)
CREATE POLICY "Allow inserts" ON heartbeats
  FOR INSERT 
  WITH CHECK (true);

-- Create a policy to allow reads
CREATE POLICY "Allow reads" ON heartbeats
  FOR SELECT
  USING (true);

-- Optional: Create a view for latest heartbeats
CREATE OR REPLACE VIEW latest_heartbeats AS
SELECT DISTINCT ON (service_id)
  service_id,
  service_name,
  timestamp,
  status,
  metrics
FROM heartbeats
ORDER BY service_id, timestamp DESC;
```

4. **Run the SQL:**
   - Click the "Run" button or press `Cmd+Enter` (Mac) or `Ctrl+Enter` (Windows/Linux)
   - You should see "Success. No rows returned" message

5. **Verify table creation:**
   - Go to "Table Editor" in the left sidebar
   - You should see the "heartbeats" table listed
   - Click on it to see the structure

## Step 2: Deploy Edge Function via Dashboard

1. **Navigate to Edge Functions:**
   https://supabase.com/dashboard/project/vpltmayuictwxjqptena/functions

2. **Create new function:**
   - Click "New function" button
   - Name it: `heartbeat`
   - **IMPORTANT:** Uncheck "Verify JWT" to make it public

3. **Add the function code:**
   Copy and paste this TypeScript code:

```typescript
// Simple Public Heartbeat Endpoint - No Authentication Required
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req) => {
  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // Only accept POST
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  try {
    const body = await req.json()
    
    // Minimal validation - just need service_id
    if (!body.service_id) {
      return new Response(
        JSON.stringify({ error: 'service_id required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Initialize Supabase
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Store heartbeat
    const { error } = await supabase
      .from('heartbeats')
      .insert({
        service_id: body.service_id,
        service_name: body.service_name || body.service_id,
        timestamp: body.timestamp || new Date().toISOString(),
        status: body.status || 'unknown',
        metrics: body.metrics || {},
        metadata: {
          hostname: body.hostname,
          ip: req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip')
        }
      })

    if (error) {
      console.error('Database error:', error)
      return new Response(
        JSON.stringify({ error: 'Failed to save heartbeat' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Return simple success
    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
```

4. **Deploy the function:**
   - Click "Deploy" button
   - Wait for deployment to complete (usually takes 30-60 seconds)

## Step 3: Test Your Setup

Once both the table and Edge Function are deployed:

### Test with curl:
```bash
curl -X POST https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat \
  -H 'Content-Type: application/json' \
  -d '{"service_id": "test-service", "status": "healthy", "metrics": {"cpu": 45, "memory": 60}}'
```

Expected response:
```json
{"success": true}
```

### Check if data was saved:
```bash
source .env
curl -X GET "$SUPABASE_PROJECT_URL/rest/v1/heartbeats?service_id=eq.test-service" \
  -H "apikey: $SUPABASE_API_KEY" \
  -H "Authorization: Bearer $SUPABASE_API_KEY"
```

### Or use the test script:
```bash
node test-supabase-endpoint.js
```

## Step 4: Configure Your Services

Each service needs these environment variables:
```bash
MONITOR_URL=https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat
SERVICE_ID=your-service-name
```

## Troubleshooting

### If table creation fails:
- Make sure you're in the correct project (vpltmayuictwxjqptena)
- Check SQL syntax in the error message
- Try creating a simple table first, then add indexes

### If Edge Function deployment fails:
- Make sure JWT verification is DISABLED
- Check for syntax errors in the TypeScript code
- Look at function logs for error details

### If heartbeats aren't saving:
- Verify the table exists in Table Editor
- Check Edge Function logs for errors
- Make sure RLS policies are created

## Alternative: Using Supabase AI Assistant

Supabase Studio 3.0 includes an AI assistant that can help create tables:

1. Go to SQL Editor
2. Click on the AI assistant icon
3. Type: "create a heartbeats table with service_id, service_name, timestamp, status, metrics jsonb, and metadata jsonb"
4. Review the generated SQL and click "Run"

## URLs for Quick Access

- **Dashboard:** https://supabase.com/dashboard/project/vpltmayuictwxjqptena
- **SQL Editor:** https://supabase.com/dashboard/project/vpltmayuictwxjqptena/sql
- **Table Editor:** https://supabase.com/dashboard/project/vpltmayuictwxjqptena/editor
- **Edge Functions:** https://supabase.com/dashboard/project/vpltmayuictwxjqptena/functions
- **Function Logs:** https://supabase.com/dashboard/project/vpltmayuictwxjqptena/logs/edge-functions

## Your Endpoint

Once deployed, your monitoring endpoint will be:
```
https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat
```
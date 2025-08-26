# Manual Deployment via Supabase Dashboard

Since the Supabase API is having issues, deploy manually via the dashboard:

## 1. Go to your Functions page:
https://supabase.com/dashboard/project/vpltmayuictwxjqptena/functions

## 2. Click "New function"

## 3. Use these settings:
- **Name:** `heartbeat`
- **Verify JWT:** UNCHECKED (Important!)

## 4. Copy this code:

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

## 5. Click "Deploy"

## 6. Test the deployment:
```bash
node test-supabase-endpoint.js
```

Or with curl:
```bash
curl -X POST https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat \
  -H 'Content-Type: application/json' \
  -d '{"service_id": "test-service", "status": "healthy"}'
```

## Your Endpoint
Once deployed, your heartbeat endpoint will be:
```
https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat
```

## Configure Services
Each service just needs:
```bash
MONITOR_URL=https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat
SERVICE_ID=mech-llms
```
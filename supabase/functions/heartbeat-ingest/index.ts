// Public Edge Function for Heartbeat Ingestion
// No authentication required, uses service tokens instead

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { createHash } from 'https://deno.land/std@0.168.0/crypto/mod.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-service-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

// Service tokens - these should be unique per service
// In production, store these in Supabase secrets
const SERVICE_TOKENS = new Map([
  ['mech-llms', Deno.env.get('TOKEN_MECH_LLMS') || 'dev-token-llms'],
  ['mech-indexer', Deno.env.get('TOKEN_MECH_INDEXER') || 'dev-token-indexer'],
  ['mech-sequences', Deno.env.get('TOKEN_MECH_SEQUENCES') || 'dev-token-sequences'],
  ['mech-reader', Deno.env.get('TOKEN_MECH_READER') || 'dev-token-reader'],
  ['mech-storage', Deno.env.get('TOKEN_MECH_STORAGE') || 'dev-token-storage'],
  ['mech-queue', Deno.env.get('TOKEN_MECH_QUEUE') || 'dev-token-queue'],
  ['mech-evolve', Deno.env.get('TOKEN_MECH_EVOLVE') || 'dev-token-evolve'],
  ['mech-apps', Deno.env.get('TOKEN_MECH_APPS') || 'dev-token-apps'],
])

// Rate limiting: Track requests per service
const requestCounts = new Map<string, { count: number; resetTime: number }>()

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  // Only allow POST
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed' }),
      {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  try {
    // Parse request body
    const body = await req.json()
    const {
      service_id,
      service_name,
      token,
      timestamp,
      status,
      health_check,
      metrics,
      metadata
    } = body

    // Validate required fields
    if (!service_id || !token) {
      return new Response(
        JSON.stringify({ error: 'Missing required fields: service_id and token' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    // Validate service token
    const expectedToken = SERVICE_TOKENS.get(service_id)
    if (!expectedToken) {
      console.log(`Unknown service: ${service_id}`)
      return new Response(
        JSON.stringify({ error: 'Unknown service' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    // Simple token validation (in production, use HMAC or JWT)
    if (token !== expectedToken) {
      console.log(`Invalid token for service: ${service_id}`)
      return new Response(
        JSON.stringify({ error: 'Invalid token' }),
        {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    // Rate limiting: Max 60 requests per minute per service
    const now = Date.now()
    const rateLimit = requestCounts.get(service_id) || { count: 0, resetTime: now + 60000 }
    
    if (now > rateLimit.resetTime) {
      // Reset counter
      rateLimit.count = 1
      rateLimit.resetTime = now + 60000
    } else {
      rateLimit.count++
      if (rateLimit.count > 60) {
        return new Response(
          JSON.stringify({ error: 'Rate limit exceeded. Max 60 requests per minute.' }),
          {
            status: 429,
            headers: { 
              ...corsHeaders, 
              'Content-Type': 'application/json',
              'Retry-After': Math.ceil((rateLimit.resetTime - now) / 1000).toString()
            },
          }
        )
      }
    }
    requestCounts.set(service_id, rateLimit)

    // Initialize Supabase client with service role key
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Prepare heartbeat data
    const heartbeatData = {
      service_id,
      service_name: service_name || service_id,
      timestamp: timestamp || new Date().toISOString(),
      status: status || 'unknown',
      health_check: health_check || null,
      metrics: metrics || null,
      metadata: {
        ...metadata,
        received_at: new Date().toISOString(),
        client_ip: req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || 'unknown'
      }
    }

    // Insert heartbeat into database
    const { data, error } = await supabase
      .from('heartbeats')
      .insert(heartbeatData)
      .select()
      .single()

    if (error) {
      console.error('Database error:', error)
      return new Response(
        JSON.stringify({ error: 'Failed to save heartbeat' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    // Check if this is first heartbeat after timeout
    const { data: lastHeartbeat } = await supabase
      .from('heartbeats')
      .select('timestamp')
      .eq('service_id', service_id)
      .order('timestamp', { ascending: false })
      .limit(2)

    // If service was down and is now healthy, resolve incidents
    if (status === 'healthy' && lastHeartbeat?.length === 2) {
      const timeSinceLast = Date.now() - new Date(lastHeartbeat[1].timestamp).getTime()
      
      // If more than 5 minutes since last heartbeat, service recovered
      if (timeSinceLast > 300000) {
        await supabase
          .from('incidents')
          .update({
            status: 'resolved',
            resolved_at: new Date().toISOString(),
            resolution_notes: 'Service recovered - heartbeat received'
          })
          .eq('service_id', service_id)
          .eq('status', 'open')
      }
    }

    // Return success response
    return new Response(
      JSON.stringify({
        success: true,
        message: 'Heartbeat received',
        service_id,
        timestamp: heartbeatData.timestamp
      }),
      {
        status: 201,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )

  } catch (error) {
    console.error('Error processing heartbeat:', error)
    return new Response(
      JSON.stringify({ 
        error: 'Internal server error',
        message: error.message 
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }
})

// Helper function to validate heartbeat data
function validateHeartbeat(data: any): { valid: boolean; errors: string[] } {
  const errors: string[] = []

  if (!data.service_id) errors.push('service_id is required')
  if (!data.token) errors.push('token is required')
  
  // Validate timestamp if provided
  if (data.timestamp) {
    const date = new Date(data.timestamp)
    if (isNaN(date.getTime())) {
      errors.push('Invalid timestamp format')
    }
    // Reject timestamps too far in the future (more than 1 minute)
    if (date.getTime() > Date.now() + 60000) {
      errors.push('Timestamp cannot be in the future')
    }
  }

  // Validate status if provided
  if (data.status && !['healthy', 'unhealthy', 'degraded', 'error', 'timeout'].includes(data.status)) {
    errors.push('Invalid status value')
  }

  return {
    valid: errors.length === 0,
    errors
  }
}
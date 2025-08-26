// Supabase Edge Function for Health Monitoring
// Runs on a cron schedule to check all services

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface Service {
  service_id: string
  service_name: string
  health_endpoint: string
  timeout_threshold_seconds: number
  is_active: boolean
  alert_channels: {
    slack: boolean
    email: boolean
  }
}

interface Incident {
  service_id: string
  incident_type: string
  status: string
  severity: string
  error_details: any
}

serve(async (req) => {
  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // Initialize Supabase client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const slackWebhook = Deno.env.get('SLACK_WEBHOOK_URL')
    
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Get all active services
    const { data: services, error: servicesError } = await supabase
      .from('services')
      .select('*')
      .eq('is_active', true)

    if (servicesError) {
      throw new Error(`Failed to fetch services: ${servicesError.message}`)
    }

    console.log(`Checking health for ${services?.length || 0} services`)

    const results = await Promise.all(
      (services || []).map(async (service: Service) => {
        const result = await checkServiceHealth(service, supabase)
        
        // Send alerts if needed
        if (result.status === 'unhealthy' || result.status === 'timeout') {
          await handleUnhealthyService(service, result, supabase, slackWebhook)
        } else if (result.status === 'healthy') {
          await resolveIncidents(service.service_id, supabase)
        }
        
        return result
      })
    )

    // Check for timeout incidents
    await checkTimeoutIncidents(supabase, slackWebhook)

    // Clean up old data
    await cleanupOldData(supabase)

    return new Response(
      JSON.stringify({
        success: true,
        timestamp: new Date().toISOString(),
        services_checked: results.length,
        results: results
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      }
    )
  } catch (error) {
    console.error('Health monitor error:', error)
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      }
    )
  }
})

async function checkServiceHealth(service: Service, supabase: any) {
  const startTime = Date.now()
  
  try {
    // Check if service has recent heartbeats
    const { data: recentHeartbeats, error: heartbeatError } = await supabase
      .from('heartbeats')
      .select('*')
      .eq('service_id', service.service_id)
      .gte('timestamp', new Date(Date.now() - 5 * 60 * 1000).toISOString()) // Last 5 minutes
      .order('timestamp', { ascending: false })
      .limit(5)

    if (heartbeatError) {
      console.error(`Error fetching heartbeats for ${service.service_id}:`, heartbeatError)
    }

    // Check if service has timed out
    const latestHeartbeat = recentHeartbeats?.[0]
    if (latestHeartbeat) {
      const timeSinceLastHeartbeat = Date.now() - new Date(latestHeartbeat.timestamp).getTime()
      if (timeSinceLastHeartbeat > service.timeout_threshold_seconds * 1000) {
        return {
          service_id: service.service_id,
          service_name: service.service_name,
          status: 'timeout',
          last_heartbeat: latestHeartbeat.timestamp,
          time_since_heartbeat: Math.floor(timeSinceLastHeartbeat / 1000),
          message: `No heartbeat received for ${Math.floor(timeSinceLastHeartbeat / 1000)} seconds`
        }
      }
    }

    // Perform active health check if endpoint is configured
    if (service.health_endpoint) {
      try {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 10000) // 10 second timeout
        
        const response = await fetch(service.health_endpoint, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mech-Monitor/2.0'
          }
        })
        
        clearTimeout(timeout)
        const responseTime = Date.now() - startTime
        
        let healthData = null
        try {
          healthData = await response.json()
        } catch {
          // Response might not be JSON
        }
        
        // Store health check result
        await supabase
          .from('heartbeats')
          .insert({
            service_id: service.service_id,
            service_name: service.service_name,
            status: response.ok ? 'healthy' : 'unhealthy',
            health_check: {
              statusCode: response.status,
              responseTime: responseTime,
              data: healthData
            }
          })
        
        return {
          service_id: service.service_id,
          service_name: service.service_name,
          status: response.ok ? 'healthy' : 'unhealthy',
          status_code: response.status,
          response_time: responseTime,
          health_data: healthData
        }
      } catch (error: any) {
        return {
          service_id: service.service_id,
          service_name: service.service_name,
          status: 'error',
          error: error.message,
          response_time: Date.now() - startTime
        }
      }
    }

    // If no active check and heartbeats are recent, consider healthy
    if (latestHeartbeat && latestHeartbeat.status === 'healthy') {
      return {
        service_id: service.service_id,
        service_name: service.service_name,
        status: 'healthy',
        based_on: 'heartbeat',
        last_heartbeat: latestHeartbeat.timestamp
      }
    }

    return {
      service_id: service.service_id,
      service_name: service.service_name,
      status: 'unknown',
      message: 'No health endpoint configured and no recent heartbeats'
    }
  } catch (error: any) {
    console.error(`Error checking health for ${service.service_id}:`, error)
    return {
      service_id: service.service_id,
      service_name: service.service_name,
      status: 'error',
      error: error.message
    }
  }
}

async function handleUnhealthyService(
  service: Service,
  healthResult: any,
  supabase: any,
  slackWebhook?: string
) {
  // Check if there's already an open incident
  const { data: openIncidents } = await supabase
    .from('incidents')
    .select('*')
    .eq('service_id', service.service_id)
    .eq('status', 'open')
    .limit(1)

  if (!openIncidents || openIncidents.length === 0) {
    // Create new incident
    const incidentType = healthResult.status === 'timeout' ? 'heartbeat_timeout' : 'health_check_failure'
    const severity = healthResult.status === 'timeout' ? 'high' : 'medium'
    
    const { data: incident, error } = await supabase
      .from('incidents')
      .insert({
        service_id: service.service_id,
        incident_type: incidentType,
        status: 'open',
        severity: severity,
        error_details: healthResult
      })
      .select()
      .single()

    if (error) {
      console.error('Failed to create incident:', error)
      return
    }

    // Send Slack alert if configured
    if (service.alert_channels?.slack && slackWebhook) {
      await sendSlackAlert(service, incident, healthResult, slackWebhook)
    }
  }
}

async function resolveIncidents(serviceId: string, supabase: any) {
  // Auto-resolve open incidents for recovered service
  const { error } = await supabase
    .from('incidents')
    .update({
      status: 'resolved',
      resolved_at: new Date().toISOString(),
      resolution_notes: 'Service recovered - auto-resolved by health monitor'
    })
    .eq('service_id', serviceId)
    .eq('status', 'open')

  if (error) {
    console.error(`Failed to resolve incidents for ${serviceId}:`, error)
  }
}

async function checkTimeoutIncidents(supabase: any, slackWebhook?: string) {
  // Check for services that haven't sent heartbeats in their timeout window
  const { data: services } = await supabase
    .from('services')
    .select('*')
    .eq('is_active', true)

  for (const service of services || []) {
    const { data: lastHeartbeat } = await supabase
      .from('heartbeats')
      .select('timestamp')
      .eq('service_id', service.service_id)
      .order('timestamp', { ascending: false })
      .limit(1)
      .single()

    if (!lastHeartbeat) {
      // No heartbeat ever received
      await handleUnhealthyService(
        service,
        {
          status: 'timeout',
          message: 'No heartbeat ever received'
        },
        supabase,
        slackWebhook
      )
    } else {
      const timeSince = Date.now() - new Date(lastHeartbeat.timestamp).getTime()
      if (timeSince > service.timeout_threshold_seconds * 1000) {
        await handleUnhealthyService(
          service,
          {
            status: 'timeout',
            last_heartbeat: lastHeartbeat.timestamp,
            time_since: Math.floor(timeSince / 1000)
          },
          supabase,
          slackWebhook
        )
      }
    }
  }
}

async function sendSlackAlert(
  service: Service,
  incident: Incident,
  healthResult: any,
  webhookUrl: string
) {
  const emoji = incident.severity === 'critical' ? '🚨' :
                incident.severity === 'high' ? '⚠️' : '📢'
  
  const message = {
    text: `${emoji} Alert: ${service.service_name}`,
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `${service.service_name} - ${incident.severity.toUpperCase()} Alert`
        }
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Service ID:*\n${service.service_id}`
          },
          {
            type: 'mrkdwn',
            text: `*Status:*\n${healthResult.status}`
          },
          {
            type: 'mrkdwn',
            text: `*Incident Type:*\n${incident.incident_type}`
          },
          {
            type: 'mrkdwn',
            text: `*Time:*\n${new Date().toLocaleString()}`
          }
        ]
      }
    ]
  }

  if (healthResult.message) {
    message.blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Details:*\n${healthResult.message}`
      }
    })
  }

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message)
    })
  } catch (error) {
    console.error('Failed to send Slack alert:', error)
  }
}

async function cleanupOldData(supabase: any) {
  // Delete heartbeats older than 30 days
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  
  const { error } = await supabase
    .from('heartbeats')
    .delete()
    .lt('timestamp', thirtyDaysAgo)

  if (error) {
    console.error('Failed to cleanup old heartbeats:', error)
  }
}
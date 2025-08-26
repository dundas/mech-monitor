-- Cron Jobs for Monitoring
-- Run this in your Supabase SQL editor after creating the tables

-- Enable pg_cron extension if not already enabled
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Grant usage on cron schema to postgres user
GRANT USAGE ON SCHEMA cron TO postgres;

-- Schedule health monitor to run every minute
-- This calls the Edge Function to check all services
SELECT cron.schedule(
  'health-monitor-check',
  '* * * * *', -- Every minute
  $$
  SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/health-monitor',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.supabase_service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'trigger', 'cron',
      'timestamp', now()
    )
  );
  $$
);

-- Schedule timeout checker to run every 5 minutes
-- This specifically checks for services that haven't sent heartbeats
SELECT cron.schedule(
  'heartbeat-timeout-check',
  '*/5 * * * *', -- Every 5 minutes
  $$
  SELECT check_service_timeouts();
  $$
);

-- Schedule incident auto-resolution to run every 5 minutes
-- This resolves incidents for recovered services
SELECT cron.schedule(
  'auto-resolve-incidents',
  '*/5 * * * *', -- Every 5 minutes
  $$
  SELECT auto_resolve_incidents();
  $$
);

-- Schedule cleanup of old heartbeats to run daily at 2 AM
SELECT cron.schedule(
  'cleanup-old-heartbeats',
  '0 2 * * *', -- Daily at 2 AM
  $$
  SELECT cleanup_old_heartbeats();
  $$
);

-- Schedule daily summary report at 9 AM
SELECT cron.schedule(
  'daily-summary-report',
  '0 9 * * *', -- Daily at 9 AM
  $$
  SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/daily-summary',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.supabase_service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'trigger', 'cron',
      'type', 'daily_summary'
    )
  );
  $$
);

-- Function to list all scheduled jobs
CREATE OR REPLACE FUNCTION list_monitoring_jobs()
RETURNS TABLE (
  jobid bigint,
  schedule text,
  command text,
  nodename text,
  nodeport int,
  database text,
  username text,
  active boolean
) AS $$
BEGIN
  RETURN QUERY
  SELECT * FROM cron.job
  WHERE jobname IN (
    'health-monitor-check',
    'heartbeat-timeout-check',
    'auto-resolve-incidents',
    'cleanup-old-heartbeats',
    'daily-summary-report'
  );
END;
$$ LANGUAGE plpgsql;

-- Function to pause monitoring (useful for maintenance)
CREATE OR REPLACE FUNCTION pause_monitoring()
RETURNS void AS $$
BEGIN
  UPDATE cron.job SET active = false 
  WHERE jobname IN (
    'health-monitor-check',
    'heartbeat-timeout-check',
    'auto-resolve-incidents'
  );
END;
$$ LANGUAGE plpgsql;

-- Function to resume monitoring
CREATE OR REPLACE FUNCTION resume_monitoring()
RETURNS void AS $$
BEGIN
  UPDATE cron.job SET active = true 
  WHERE jobname IN (
    'health-monitor-check',
    'heartbeat-timeout-check',
    'auto-resolve-incidents'
  );
END;
$$ LANGUAGE plpgsql;

-- Create indexes for better cron performance
CREATE INDEX IF NOT EXISTS idx_heartbeats_created_at ON heartbeats(created_at);
CREATE INDEX IF NOT EXISTS idx_incidents_updated_at ON incidents(updated_at);

-- Comments for documentation
COMMENT ON FUNCTION list_monitoring_jobs() IS 'Lists all scheduled monitoring cron jobs';
COMMENT ON FUNCTION pause_monitoring() IS 'Pauses all monitoring cron jobs (for maintenance)';
COMMENT ON FUNCTION resume_monitoring() IS 'Resumes all monitoring cron jobs after maintenance';
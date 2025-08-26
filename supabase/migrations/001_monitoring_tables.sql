-- Monitoring Tables for Mech Services
-- Run this in your Supabase SQL editor

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_cron" SCHEMA extensions;

-- Services configuration table
CREATE TABLE IF NOT EXISTS services (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  service_id VARCHAR(100) UNIQUE NOT NULL,
  service_name VARCHAR(255) NOT NULL,
  description TEXT,
  health_endpoint VARCHAR(500),
  expected_interval_seconds INT DEFAULT 60,
  timeout_threshold_seconds INT DEFAULT 300,
  is_active BOOLEAN DEFAULT true,
  alert_channels JSONB DEFAULT '{"slack": true, "email": false}',
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Heartbeats table (partitioned by month for performance)
CREATE TABLE IF NOT EXISTS heartbeats (
  id UUID DEFAULT uuid_generate_v4(),
  service_id VARCHAR(100) NOT NULL,
  service_name VARCHAR(255),
  timestamp TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  status VARCHAR(50) NOT NULL CHECK (status IN ('healthy', 'unhealthy', 'degraded', 'error', 'timeout')),
  health_check JSONB,
  metrics JSONB,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (id, timestamp)
) PARTITION BY RANGE (timestamp);

-- Create partitions for the next 12 months
DO $$
DECLARE
  start_date DATE := DATE_TRUNC('month', CURRENT_DATE);
  end_date DATE;
  partition_name TEXT;
BEGIN
  FOR i IN 0..11 LOOP
    end_date := start_date + INTERVAL '1 month';
    partition_name := 'heartbeats_' || TO_CHAR(start_date, 'YYYY_MM');
    
    EXECUTE format('
      CREATE TABLE IF NOT EXISTS %I PARTITION OF heartbeats
      FOR VALUES FROM (%L) TO (%L)',
      partition_name,
      start_date,
      end_date
    );
    
    start_date := end_date;
  END LOOP;
END $$;

-- Incidents table
CREATE TABLE IF NOT EXISTS incidents (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  service_id VARCHAR(100) NOT NULL,
  incident_type VARCHAR(50) NOT NULL CHECK (incident_type IN ('heartbeat_timeout', 'health_check_failure', 'high_error_rate', 'high_response_time')),
  status VARCHAR(50) NOT NULL CHECK (status IN ('open', 'acknowledged', 'resolved')),
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  detected_at TIMESTAMPTZ DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  error_details JSONB,
  resolution_notes TEXT,
  alert_sent BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Service status view (latest status for each service)
CREATE OR REPLACE VIEW service_status AS
WITH latest_heartbeats AS (
  SELECT DISTINCT ON (service_id)
    h.service_id,
    h.service_name,
    h.timestamp as last_heartbeat,
    h.status,
    h.health_check,
    h.metrics,
    s.expected_interval_seconds,
    s.timeout_threshold_seconds,
    s.is_active,
    EXTRACT(EPOCH FROM (NOW() - h.timestamp)) as seconds_since_heartbeat
  FROM heartbeats h
  JOIN services s ON s.service_id = h.service_id
  WHERE h.timestamp > NOW() - INTERVAL '24 hours'
  ORDER BY h.service_id, h.timestamp DESC
)
SELECT 
  *,
  CASE 
    WHEN NOT is_active THEN 'inactive'
    WHEN seconds_since_heartbeat > timeout_threshold_seconds THEN 'timeout'
    WHEN seconds_since_heartbeat > expected_interval_seconds * 2 THEN 'delayed'
    WHEN status = 'healthy' THEN 'healthy'
    ELSE status
  END as current_status
FROM latest_heartbeats;

-- Indexes for performance
CREATE INDEX idx_heartbeats_service_id_timestamp ON heartbeats(service_id, timestamp DESC);
CREATE INDEX idx_heartbeats_status ON heartbeats(status);
CREATE INDEX idx_incidents_service_id ON incidents(service_id);
CREATE INDEX idx_incidents_status ON incidents(status);
CREATE INDEX idx_incidents_detected_at ON incidents(detected_at DESC);

-- Row Level Security
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE heartbeats ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;

-- Policies (adjust based on your auth setup)
CREATE POLICY "Public read access to services" ON services FOR SELECT USING (true);
CREATE POLICY "Public insert heartbeats" ON heartbeats FOR INSERT WITH CHECK (true);
CREATE POLICY "Public read heartbeats" ON heartbeats FOR SELECT USING (true);
CREATE POLICY "Public read incidents" ON incidents FOR SELECT USING (true);

-- Function to automatically clean up old heartbeats (keep 30 days)
CREATE OR REPLACE FUNCTION cleanup_old_heartbeats()
RETURNS void AS $$
BEGIN
  DELETE FROM heartbeats 
  WHERE timestamp < NOW() - INTERVAL '30 days';
END;
$$ LANGUAGE plpgsql;

-- Function to detect timeouts and create incidents
CREATE OR REPLACE FUNCTION check_service_timeouts()
RETURNS void AS $$
DECLARE
  service_record RECORD;
  open_incident RECORD;
BEGIN
  -- Check each active service
  FOR service_record IN 
    SELECT 
      s.service_id,
      s.service_name,
      s.timeout_threshold_seconds,
      MAX(h.timestamp) as last_heartbeat
    FROM services s
    LEFT JOIN heartbeats h ON s.service_id = h.service_id
    WHERE s.is_active = true
    GROUP BY s.service_id, s.service_name, s.timeout_threshold_seconds
  LOOP
    -- Check if service has timed out
    IF service_record.last_heartbeat IS NULL OR 
       EXTRACT(EPOCH FROM (NOW() - service_record.last_heartbeat)) > service_record.timeout_threshold_seconds THEN
      
      -- Check if there's already an open incident
      SELECT * INTO open_incident
      FROM incidents
      WHERE service_id = service_record.service_id
        AND status = 'open'
        AND incident_type = 'heartbeat_timeout'
      LIMIT 1;
      
      -- Create incident if none exists
      IF NOT FOUND THEN
        INSERT INTO incidents (
          service_id,
          incident_type,
          status,
          severity,
          error_details
        ) VALUES (
          service_record.service_id,
          'heartbeat_timeout',
          'open',
          'high',
          jsonb_build_object(
            'last_heartbeat', service_record.last_heartbeat,
            'timeout_seconds', service_record.timeout_threshold_seconds
          )
        );
      END IF;
    END IF;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

-- Function to auto-resolve incidents when service recovers
CREATE OR REPLACE FUNCTION auto_resolve_incidents()
RETURNS void AS $$
BEGIN
  UPDATE incidents
  SET 
    status = 'resolved',
    resolved_at = NOW(),
    resolution_notes = 'Auto-resolved: Service recovered',
    updated_at = NOW()
  WHERE status = 'open'
    AND service_id IN (
      SELECT service_id 
      FROM service_status 
      WHERE current_status = 'healthy'
    );
END;
$$ LANGUAGE plpgsql;

-- Trigger to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_services_updated_at BEFORE UPDATE ON services
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_incidents_updated_at BEFORE UPDATE ON incidents
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
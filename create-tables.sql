-- Simple Heartbeats Table for Monitoring
-- Run this in Supabase SQL Editor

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

-- Create index for better performance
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

-- Optional: Create a simple view for latest heartbeats
CREATE OR REPLACE VIEW latest_heartbeats AS
SELECT DISTINCT ON (service_id)
  service_id,
  service_name,
  timestamp,
  status,
  metrics
FROM heartbeats
ORDER BY service_id, timestamp DESC;
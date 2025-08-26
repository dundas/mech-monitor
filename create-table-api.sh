#!/bin/bash

# Create tables using Supabase API
source .env

echo "Creating heartbeats table via Supabase API..."

# Try using the SQL endpoint
curl -X POST "https://api.supabase.com/v1/projects/vpltmayuictwxjqptena/sql" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "CREATE TABLE IF NOT EXISTS heartbeats (id UUID DEFAULT gen_random_uuid() PRIMARY KEY, service_id VARCHAR(100) NOT NULL, service_name VARCHAR(255), timestamp TIMESTAMPTZ DEFAULT NOW(), status VARCHAR(50), metrics JSONB, metadata JSONB, created_at TIMESTAMPTZ DEFAULT NOW()); CREATE INDEX IF NOT EXISTS idx_heartbeats_service_id ON heartbeats(service_id); CREATE INDEX IF NOT EXISTS idx_heartbeats_timestamp ON heartbeats(timestamp DESC);"
  }' 2>&1

echo ""
echo "Checking if table was created..."

# Check if table exists
curl -X GET "$SUPABASE_PROJECT_URL/rest/v1/heartbeats?limit=1" \
  -H "apikey: $SUPABASE_API_KEY" \
  -H "Authorization: Bearer $SUPABASE_API_KEY" 2>&1 | head -5
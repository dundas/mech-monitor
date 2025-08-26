#!/bin/bash

# Test direct insert to Supabase table
source .env

echo "Testing direct insert to heartbeats table..."
echo ""

# Test data
DATA='{
  "service_id": "test-service",
  "service_name": "Test Service",
  "status": "healthy",
  "metrics": {"cpu": 45, "memory": 60}
}'

# Insert via REST API
curl -X POST "$SUPABASE_PROJECT_URL/rest/v1/heartbeats" \
  -H "apikey: $SUPABASE_API_KEY" \
  -H "Authorization: Bearer $SUPABASE_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Prefer: return=representation" \
  -d "$DATA"

echo ""
echo ""
echo "Checking if insert worked..."

# Query the data back
curl -X GET "$SUPABASE_PROJECT_URL/rest/v1/heartbeats?service_id=eq.test-service&limit=1" \
  -H "apikey: $SUPABASE_API_KEY" \
  -H "Authorization: Bearer $SUPABASE_API_KEY" | python3 -m json.tool
#!/bin/bash

# Deploy heartbeat function to Supabase
set -e

# Load environment variables
source .env

# Extract project ref from URL
PROJECT_REF=$(echo $SUPABASE_PROJECT_URL | sed 's/https:\/\/\([^.]*\).*/\1/')

echo "========================================="
echo "  Deploying to Supabase"
echo "========================================="
echo ""
echo "Project: $PROJECT_REF"
echo "URL: $SUPABASE_PROJECT_URL"
echo ""

# First, we need to login with an access token
# You need to get this from https://supabase.com/dashboard/account/tokens
if [ -z "$SUPABASE_ACCESS_TOKEN" ]; then
  echo "⚠️  SUPABASE_ACCESS_TOKEN not set"
  echo ""
  echo "To deploy Edge Functions, you need an access token:"
  echo "1. Go to https://supabase.com/dashboard/account/tokens"
  echo "2. Create a new access token"
  echo "3. Run: export SUPABASE_ACCESS_TOKEN=<your-token>"
  echo "4. Run this script again"
  echo ""
  echo "Alternatively, you can deploy via the Supabase Dashboard:"
  echo "https://supabase.com/dashboard/project/$PROJECT_REF/functions"
  exit 1
fi

# Deploy the function
echo "Deploying heartbeat function..."
supabase functions deploy heartbeat \
  --project-ref $PROJECT_REF \
  --no-verify-jwt

echo ""
echo "✅ Function deployed!"
echo ""
echo "========================================="
echo "  Test Your Endpoint"
echo "========================================="
echo ""
echo "Endpoint: $SUPABASE_PROJECT_URL/functions/v1/heartbeat"
echo ""
echo "Test command:"
echo "curl -X POST $SUPABASE_PROJECT_URL/functions/v1/heartbeat \\"
echo "  -H 'Content-Type: application/json' \\"
echo "  -d '{\"service_id\": \"test-service\", \"status\": \"healthy\"}'"
echo ""
echo "Or use the test script:"
echo "node test-heartbeat.js $SUPABASE_PROJECT_URL/functions/v1/heartbeat"
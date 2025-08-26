#!/bin/bash

# Deploy Heartbeat Function to Supabase
# Usage: ./deploy-function.sh <project-ref>

set -e

PROJECT_REF=$1

if [ -z "$PROJECT_REF" ]; then
  echo "Usage: ./deploy-function.sh <project-ref>"
  echo ""
  echo "You can find your project ref at:"
  echo "https://supabase.com/dashboard/project/_/settings/general"
  echo ""
  echo "It looks like: abcdefghijklmnop"
  exit 1
fi

echo "========================================="
echo "  Deploying Heartbeat Function"
echo "========================================="
echo ""

# Check if logged in
if ! supabase functions list --project-ref $PROJECT_REF 2>/dev/null; then
  echo "❌ Not logged in to Supabase"
  echo ""
  echo "Please run:"
  echo "  1. Go to https://supabase.com/dashboard/account/tokens"
  echo "  2. Create a new access token"
  echo "  3. Run: export SUPABASE_ACCESS_TOKEN=<your-token>"
  echo "  4. Run this script again"
  exit 1
fi

echo "✓ Logged in to Supabase"
echo ""

# Deploy the function
echo "Deploying heartbeat function..."
supabase functions deploy heartbeat \
  --project-ref $PROJECT_REF \
  --no-verify-jwt

if [ $? -eq 0 ]; then
  echo ""
  echo "✅ Function deployed successfully!"
  echo ""
  echo "Endpoint: https://${PROJECT_REF}.supabase.co/functions/v1/heartbeat"
  echo ""
  echo "Test with:"
  echo "curl -X POST https://${PROJECT_REF}.supabase.co/functions/v1/heartbeat \\"
  echo "  -H 'Content-Type: application/json' \\"
  echo "  -d '{\"service_id\": \"test-service\", \"status\": \"healthy\"}'"
else
  echo "❌ Deployment failed"
  exit 1
fi
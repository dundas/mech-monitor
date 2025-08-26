#!/bin/bash

# Quick deploy script for Supabase heartbeat function

echo "========================================="
echo "  Supabase Heartbeat Function Deploy"
echo "========================================="
echo ""

PROJECT_REF="vpltmayuictwxjqptena"
FUNCTION_NAME="heartbeat"

# Check if token is set
if [ -z "$SUPABASE_ACCESS_TOKEN" ]; then
  echo "❌ SUPABASE_ACCESS_TOKEN not set"
  echo ""
  echo "Please:"
  echo "1. Go to: https://supabase.com/dashboard/account/tokens"
  echo "2. Create a new token"
  echo "3. Run: export SUPABASE_ACCESS_TOKEN=<your-token>"
  echo "4. Run this script again: ./quick-deploy.sh"
  echo ""
  echo "Or deploy via dashboard:"
  echo "https://supabase.com/dashboard/project/$PROJECT_REF/functions"
  exit 1
fi

echo "✓ Access token found"
echo ""

# Deploy the function
echo "Deploying $FUNCTION_NAME function to project $PROJECT_REF..."
echo ""

supabase functions deploy $FUNCTION_NAME \
  --project-ref $PROJECT_REF \
  --no-verify-jwt

if [ $? -eq 0 ]; then
  echo ""
  echo "✅ Deployment successful!"
  echo ""
  echo "Test your endpoint:"
  echo "node test-supabase-endpoint.js"
  echo ""
  echo "Or with curl:"
  echo "curl -X POST https://$PROJECT_REF.supabase.co/functions/v1/$FUNCTION_NAME \\"
  echo "  -H 'Content-Type: application/json' \\"
  echo "  -d '{\"service_id\": \"test\", \"status\": \"healthy\"}'"
else
  echo ""
  echo "❌ Deployment failed"
  echo "Check the error above and try again"
fi
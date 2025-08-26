#!/bin/bash

# Quick setup script for Supabase monitoring
source .env

echo "🚀 Supabase Monitoring Setup"
echo "============================"
echo ""
echo "Since the Supabase API is currently unavailable (503 errors),"
echo "please set up manually via the dashboard:"
echo ""
echo "📋 Step 1: Create Table"
echo "------------------------"
echo "1. Go to SQL Editor:"
echo "   https://supabase.com/dashboard/project/vpltmayuictwxjqptena/sql"
echo ""
echo "2. Click 'New query' and paste the SQL from create-tables.sql"
echo ""
echo "3. Click 'Run' to create the table"
echo ""
echo "📦 Step 2: Deploy Edge Function"
echo "--------------------------------"
echo "1. Go to Edge Functions:"
echo "   https://supabase.com/dashboard/project/vpltmayuictwxjqptena/functions"
echo ""
echo "2. Click 'New function'"
echo "   - Name: heartbeat"
echo "   - Uncheck 'Verify JWT'"
echo ""
echo "3. Paste the code from supabase/functions/heartbeat/index.ts"
echo ""
echo "4. Click 'Deploy'"
echo ""
echo "✅ Step 3: Test Setup"
echo "---------------------"
echo "Once deployed, test with:"
echo ""
echo "curl -X POST https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat \\"
echo "  -H 'Content-Type: application/json' \\"
echo "  -d '{\"service_id\": \"test\", \"status\": \"healthy\"}'"
echo ""
echo "Or run: node test-complete-setup.js"
echo ""
echo "🔄 Checking current status..."
echo ""

# Test if table exists
echo -n "Table status: "
curl -s -X GET "$SUPABASE_PROJECT_URL/rest/v1/heartbeats?limit=1" \
  -H "apikey: $SUPABASE_API_KEY" \
  -H "Authorization: Bearer $SUPABASE_API_KEY" 2>&1 | \
  grep -q "heartbeats" && echo "❌ Not found" || echo "✅ Exists"

# Test if function exists
echo -n "Function status: "
curl -s -X POST "https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat" \
  -H 'Content-Type: application/json' \
  -d '{"test": true}' 2>&1 | \
  grep -q "service_id required" && echo "✅ Deployed" || echo "❌ Not deployed"

echo ""
echo "Once both are ✅, your monitoring is ready!"
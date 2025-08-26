#!/bin/bash

# Script to set up service-specific GitHub tokens in Cloudflare Workers

echo "Setting up GitHub tokens for Mech-Monitor services..."
echo "================================================"
echo ""
echo "You'll need to create Personal Access Tokens (PATs) for each service repository."
echo "Each token should have 'repo' scope to create and manage issues."
echo ""
echo "Create tokens at: https://github.com/settings/tokens"
echo ""

# Function to set a secret
set_secret() {
    local secret_name=$1
    local service_name=$2
    
    echo ""
    echo "Setting up $service_name..."
    echo "Enter GitHub token for $service_name (or press Enter to skip):"
    read -s token
    
    if [ ! -z "$token" ]; then
        echo "$token" | wrangler secret put $secret_name
        echo "✓ Token set for $service_name"
    else
        echo "⊘ Skipped $service_name"
    fi
}

# Set default token
echo ""
echo "Setting up default GitHub token (fallback for services without specific tokens)..."
echo "Enter default GitHub token:"
read -s default_token

if [ ! -z "$default_token" ]; then
    echo "$default_token" | wrangler secret put GITHUB_TOKEN
    echo "✓ Default token set"
fi

# Set service-specific tokens
set_secret "GITHUB_TOKEN_MECH_QUEUE" "mech-queue"
set_secret "GITHUB_TOKEN_MECH_INDEXER" "mech-indexer"
set_secret "GITHUB_TOKEN_MECH_LLM" "mech-llm"
set_secret "GITHUB_TOKEN_MECH_SEQUENCES" "mech-sequences"
set_secret "GITHUB_TOKEN_MECH_STORAGE" "mech-storage"
set_secret "GITHUB_TOKEN_MECH_READER" "mech-reader"
set_secret "GITHUB_TOKEN_MECH_EVOLVE" "mech-evolve"
set_secret "GITHUB_TOKEN_MECH_APPS" "mech-apps"

# Set MongoDB secrets
echo ""
echo "Setting up MongoDB credentials..."
echo "Enter MongoDB Data API Key:"
read -s mongo_key

if [ ! -z "$mongo_key" ]; then
    echo "$mongo_key" | wrangler secret put MONGODB_DATA_API_KEY
    echo "✓ MongoDB API key set"
fi

echo "Enter MongoDB App ID:"
read mongo_app

if [ ! -z "$mongo_app" ]; then
    echo "$mongo_app" | wrangler secret put MONGODB_APP_ID
    echo "✓ MongoDB App ID set"
fi

# Set webhook URLs
echo ""
echo "Setting up notification webhooks (optional)..."
echo "Enter default Slack webhook URL (or press Enter to skip):"
read webhook

if [ ! -z "$webhook" ]; then
    echo "$webhook" | wrangler secret put NOTIFICATION_WEBHOOK
    echo "✓ Default webhook set"
fi

echo ""
echo "================================================"
echo "Setup complete!"
echo ""
echo "To set service-specific webhooks, run:"
echo "  wrangler secret put WEBHOOK_MECH_QUEUE"
echo "  wrangler secret put WEBHOOK_MECH_LLM"
echo "  etc."
echo ""
echo "To deploy to production, run:"
echo "  npm run deploy:production"
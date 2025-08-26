#!/bin/bash

# Mech Heartbeat SDK Installation Script
# This script installs and configures the heartbeat SDK for a service

set -e

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
RED='\033[0;31m'
NC='\033[0m'

print_header() {
    echo -e "${BLUE}========================================${NC}"
    echo -e "${BLUE}  Mech Heartbeat SDK Installation${NC}"
    echo -e "${BLUE}========================================${NC}"
}

print_success() {
    echo -e "${GREEN}✓${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}⚠${NC} $1"
}

print_error() {
    echo -e "${RED}✗${NC} $1"
}

print_info() {
    echo -e "${BLUE}ℹ${NC} $1"
}

# Check if running as root (not recommended)
if [ "$EUID" -eq 0 ]; then 
   print_warning "Running as root is not recommended"
fi

print_header

# Step 1: Check prerequisites
print_info "Checking prerequisites..."

# Check Node.js
if ! command -v node &> /dev/null; then
    print_error "Node.js is not installed"
    exit 1
else
    NODE_VERSION=$(node -v)
    print_success "Node.js installed: $NODE_VERSION"
fi

# Check PM2
if ! command -v pm2 &> /dev/null; then
    print_warning "PM2 is not installed. Installing globally..."
    npm install -g pm2
    print_success "PM2 installed"
else
    PM2_VERSION=$(pm2 -v)
    print_success "PM2 installed: $PM2_VERSION"
fi

# Step 2: Install the SDK
print_info "Installing Mech Heartbeat SDK..."

# Check if we should install globally or locally
read -p "Install SDK globally? (recommended) [Y/n]: " -n 1 -r
echo
if [[ $REPLY =~ ^[Nn]$ ]]; then
    npm install @mech/heartbeat-sdk --save
    print_success "SDK installed locally"
    SDK_PATH="./node_modules/@mech/heartbeat-sdk"
else
    npm install -g @mech/heartbeat-sdk
    print_success "SDK installed globally"
    SDK_PATH="@mech/heartbeat-sdk"
fi

# Step 3: Configure the service
print_info "Configuring heartbeat monitoring for your service..."

# Get service details
read -p "Enter Service ID (e.g., mech-llms): " SERVICE_ID
read -p "Enter Service Name (e.g., LLM Service): " SERVICE_NAME
read -p "Enter Health Endpoint [http://localhost:3000/health]: " HEALTH_ENDPOINT
HEALTH_ENDPOINT=${HEALTH_ENDPOINT:-"http://localhost:3000/health"}

read -p "Enter Heartbeat Interval in seconds [60]: " INTERVAL
INTERVAL=${INTERVAL:-60}
HEARTBEAT_INTERVAL=$((INTERVAL * 1000))

# Step 4: Get Supabase credentials
print_info "Supabase Configuration"
print_warning "You can find these in your Supabase project settings"

read -p "Enter Supabase URL: " SUPABASE_URL
read -p "Enter Supabase Anon Key: " SUPABASE_ANON_KEY

# Step 5: Create .env.heartbeat file
print_info "Creating configuration file..."

cat > .env.heartbeat << EOF
# Mech Heartbeat Configuration
# Generated on $(date)

# Supabase Configuration
SUPABASE_URL=$SUPABASE_URL
SUPABASE_ANON_KEY=$SUPABASE_ANON_KEY

# Service Configuration
SERVICE_ID=$SERVICE_ID
SERVICE_NAME=$SERVICE_NAME
HEALTH_ENDPOINT=$HEALTH_ENDPOINT
HEARTBEAT_INTERVAL=$HEARTBEAT_INTERVAL

# Debug mode
DEBUG=false
EOF

print_success "Created .env.heartbeat configuration file"

# Step 6: Create PM2 ecosystem file
print_info "Creating PM2 configuration..."

cat > ecosystem.heartbeat.js << EOF
module.exports = {
  apps: [{
    name: 'heartbeat-$SERVICE_ID',
    script: '$SDK_PATH/index.js',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '50M',
    env: {
      SUPABASE_URL: '$SUPABASE_URL',
      SUPABASE_ANON_KEY: '$SUPABASE_ANON_KEY',
      SERVICE_ID: '$SERVICE_ID',
      SERVICE_NAME: '$SERVICE_NAME',
      HEALTH_ENDPOINT: '$HEALTH_ENDPOINT',
      HEARTBEAT_INTERVAL: '$HEARTBEAT_INTERVAL',
      DEBUG: 'false'
    },
    error_file: './logs/heartbeat-error.log',
    out_file: './logs/heartbeat-out.log',
    time: true,
    cron_restart: '0 3 * * *'
  }]
}
EOF

print_success "Created ecosystem.heartbeat.js"

# Step 7: Create logs directory
mkdir -p logs
print_success "Created logs directory"

# Step 8: Test the configuration
print_info "Testing heartbeat configuration..."

# Run a test heartbeat
node -e "
const HeartbeatSDK = require('$SDK_PATH');
const sdk = new HeartbeatSDK({
  supabaseUrl: '$SUPABASE_URL',
  supabaseAnonKey: '$SUPABASE_ANON_KEY',
  serviceId: '$SERVICE_ID',
  serviceName: '$SERVICE_NAME',
  healthEndpoint: '$HEALTH_ENDPOINT',
  debug: true
});

sdk.sendHeartbeat().then(result => {
  if (result.success) {
    console.log('✓ Test heartbeat sent successfully');
    process.exit(0);
  } else {
    console.error('✗ Test heartbeat failed:', result.error);
    process.exit(1);
  }
}).catch(err => {
  console.error('✗ Test failed:', err.message);
  process.exit(1);
});
"

if [ $? -eq 0 ]; then
    print_success "Heartbeat test successful!"
else
    print_error "Heartbeat test failed. Please check your configuration."
    exit 1
fi

# Step 9: Start with PM2
print_info "Starting heartbeat monitor with PM2..."

pm2 start ecosystem.heartbeat.js
pm2 save

print_success "Heartbeat monitor started!"

# Step 10: Show status
echo
print_header
print_success "Installation complete!"
echo
print_info "Useful commands:"
echo "  pm2 status                    - Check heartbeat status"
echo "  pm2 logs heartbeat-$SERVICE_ID  - View heartbeat logs"
echo "  pm2 restart heartbeat-$SERVICE_ID - Restart heartbeat"
echo "  pm2 stop heartbeat-$SERVICE_ID    - Stop heartbeat"
echo
print_info "Configuration files created:"
echo "  .env.heartbeat          - Environment configuration"
echo "  ecosystem.heartbeat.js  - PM2 configuration"
echo
print_info "The heartbeat will send updates every $INTERVAL seconds to Supabase."
echo
print_success "Your service is now being monitored!"
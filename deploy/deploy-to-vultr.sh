#!/bin/bash

# Deployment script for Mech Monitor to Vultr VPS
# Usage: ./deploy-to-vultr.sh [production|staging]

set -e

ENVIRONMENT="${1:-production}"
VULTR_HOST="${VULTR_HOST}"
DEPLOY_PATH="/opt/mech-monitor"
SERVICE_NAME="mech-monitor"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${GREEN}[$(date '+%Y-%m-%d %H:%M:%S')]${NC} $1"
}

print_error() {
    echo -e "${RED}[$(date '+%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[$(date '+%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1"
}

# Check if VULTR_HOST is set
if [ -z "$VULTR_HOST" ]; then
    print_error "VULTR_HOST environment variable is not set"
    exit 1
fi

print_status "Starting deployment to $ENVIRONMENT environment on $VULTR_HOST"

# Build Docker image locally
print_status "Building Docker image..."
docker build -t mech-monitor:latest .

# Save Docker image
print_status "Saving Docker image..."
docker save mech-monitor:latest | gzip > mech-monitor.tar.gz

# Transfer files to Vultr
print_status "Transferring files to Vultr..."
scp mech-monitor.tar.gz root@$VULTR_HOST:/tmp/
scp docker-compose.yml root@$VULTR_HOST:$DEPLOY_PATH/
scp .env.$ENVIRONMENT root@$VULTR_HOST:$DEPLOY_PATH/.env
scp deploy/mech-monitor.service root@$VULTR_HOST:/tmp/
scp deploy/watchdog.sh root@$VULTR_HOST:$DEPLOY_PATH/

# Clean up local tar
rm mech-monitor.tar.gz

# Execute deployment on Vultr
print_status "Executing deployment on Vultr..."
ssh root@$VULTR_HOST << 'ENDSSH'
    set -e
    
    # Function to print status
    print_status() {
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"
    }
    
    cd /opt/mech-monitor
    
    # Stop existing service
    print_status "Stopping existing service..."
    docker-compose down || true
    pm2 stop mech-monitor || true
    systemctl stop mech-monitor || true
    
    # Load new Docker image
    print_status "Loading new Docker image..."
    docker load < /tmp/mech-monitor.tar.gz
    rm /tmp/mech-monitor.tar.gz
    
    # Start service with Docker Compose
    print_status "Starting service with Docker Compose..."
    docker-compose up -d
    
    # Wait for service to be healthy
    print_status "Waiting for service to be healthy..."
    sleep 10
    
    # Check health
    for i in {1..30}; do
        if curl -f http://localhost:3000/health > /dev/null 2>&1; then
            print_status "Service is healthy!"
            break
        fi
        if [ $i -eq 30 ]; then
            print_status "Service health check failed"
            docker-compose logs --tail=50
            exit 1
        fi
        sleep 2
    done
    
    # Setup systemd service (optional)
    if [ -f /tmp/mech-monitor.service ]; then
        print_status "Installing systemd service..."
        cp /tmp/mech-monitor.service /etc/systemd/system/
        systemctl daemon-reload
        systemctl enable mech-monitor || true
    fi
    
    # Setup watchdog
    print_status "Setting up watchdog..."
    chmod +x /opt/mech-monitor/watchdog.sh
    
    # Add watchdog to crontab if not already present
    if ! crontab -l 2>/dev/null | grep -q "watchdog.sh"; then
        (crontab -l 2>/dev/null; echo "@reboot /opt/mech-monitor/watchdog.sh &") | crontab -
        (crontab -l 2>/dev/null; echo "*/5 * * * * /opt/mech-monitor/watchdog.sh &") | crontab -
        print_status "Watchdog added to crontab"
    fi
    
    # Start watchdog
    nohup /opt/mech-monitor/watchdog.sh > /dev/null 2>&1 &
    
    print_status "Deployment completed successfully!"
    
    # Show service status
    docker-compose ps
    curl -s http://localhost:3000/health | jq . || true
ENDSSH

print_status "Deployment to $ENVIRONMENT completed successfully!"
print_status "Monitor is accessible at http://$VULTR_HOST:3000"
print_status "Health endpoint: http://$VULTR_HOST:3000/health"
print_status "Status endpoint: http://$VULTR_HOST:3000/status"
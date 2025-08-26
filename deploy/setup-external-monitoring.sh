#!/bin/bash

# Setup external monitoring for Mech Monitor
# This script configures UptimeRobot or similar services to monitor the monitor

set -e

# Configuration
MONITOR_NAME="Mech Monitor Service"
MONITOR_URL="${MONITOR_URL:-http://your-vultr-ip:3000/health}"
UPTIMEROBOT_API_KEY="${UPTIMEROBOT_API_KEY}"
ALERT_CONTACTS="${ALERT_CONTACTS}"  # Comma-separated list of contact IDs

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

print_status() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Function to setup UptimeRobot
setup_uptimerobot() {
    if [ -z "$UPTIMEROBOT_API_KEY" ]; then
        print_error "UPTIMEROBOT_API_KEY not set"
        return 1
    fi

    print_status "Setting up UptimeRobot monitor..."

    # Create monitor
    response=$(curl -s -X POST https://api.uptimerobot.com/v2/newMonitor \
        -d "api_key=$UPTIMEROBOT_API_KEY" \
        -d "format=json" \
        -d "type=1" \
        -d "friendly_name=$MONITOR_NAME" \
        -d "url=$MONITOR_URL" \
        -d "interval=300" \
        -d "timeout=30" \
        -d "keyword_type=2" \
        -d "keyword_value=healthy" \
        -d "alert_contacts=$ALERT_CONTACTS")

    # Check if successful
    if echo "$response" | grep -q '"stat":"ok"'; then
        monitor_id=$(echo "$response" | grep -oP '"id":\K[0-9]+')
        print_status "UptimeRobot monitor created successfully (ID: $monitor_id)"
        
        # Save monitor ID
        echo "$monitor_id" > .uptimerobot_monitor_id
        
        return 0
    else
        print_error "Failed to create UptimeRobot monitor"
        echo "$response"
        return 1
    fi
}

# Function to setup Pingdom (alternative)
setup_pingdom() {
    local PINGDOM_API_KEY="${PINGDOM_API_KEY}"
    local PINGDOM_EMAIL="${PINGDOM_EMAIL}"
    local PINGDOM_PASSWORD="${PINGDOM_PASSWORD}"

    if [ -z "$PINGDOM_API_KEY" ]; then
        print_warning "PINGDOM_API_KEY not set, skipping Pingdom setup"
        return 1
    fi

    print_status "Setting up Pingdom monitor..."

    # Create check
    response=$(curl -s -X POST https://api.pingdom.com/api/3.1/checks \
        -H "Authorization: Bearer $PINGDOM_API_KEY" \
        -H "Content-Type: application/json" \
        -d '{
            "name": "'"$MONITOR_NAME"'",
            "type": "http",
            "host": "'"${MONITOR_URL#http://}"'",
            "resolution": 5,
            "sendnotificationwhendown": 2,
            "notifyagainevery": 10,
            "notifywhenbackup": true,
            "encryption": false,
            "port": 3000,
            "tags": "monitor,critical"
        }')

    if echo "$response" | grep -q '"id"'; then
        check_id=$(echo "$response" | grep -oP '"id":\K[0-9]+')
        print_status "Pingdom check created successfully (ID: $check_id)"
        echo "$check_id" > .pingdom_check_id
        return 0
    else
        print_error "Failed to create Pingdom check"
        return 1
    fi
}

# Function to setup StatusPage.io integration
setup_statuspage() {
    local STATUSPAGE_API_KEY="${STATUSPAGE_API_KEY}"
    local STATUSPAGE_PAGE_ID="${STATUSPAGE_PAGE_ID}"

    if [ -z "$STATUSPAGE_API_KEY" ] || [ -z "$STATUSPAGE_PAGE_ID" ]; then
        print_warning "StatusPage.io credentials not set, skipping"
        return 1
    fi

    print_status "Setting up StatusPage.io component..."

    response=$(curl -s -X POST "https://api.statuspage.io/v1/pages/$STATUSPAGE_PAGE_ID/components" \
        -H "Authorization: OAuth $STATUSPAGE_API_KEY" \
        -H "Content-Type: application/json" \
        -d '{
            "component": {
                "name": "Monitoring Service",
                "description": "Health monitoring for all Mech services",
                "status": "operational",
                "only_show_if_degraded": false,
                "group_id": null,
                "showcase": true
            }
        }')

    if echo "$response" | grep -q '"id"'; then
        component_id=$(echo "$response" | grep -oP '"id":"[^"]+' | cut -d'"' -f4)
        print_status "StatusPage component created (ID: $component_id)"
        echo "$component_id" > .statuspage_component_id
        return 0
    else
        print_error "Failed to create StatusPage component"
        return 1
    fi
}

# Function to create a simple health check cron job
setup_local_healthcheck() {
    print_status "Setting up local health check cron job..."

    # Create health check script
    cat > /tmp/monitor-healthcheck.sh << 'EOF'
#!/bin/bash
MONITOR_URL="http://localhost:3000/health"
SLACK_WEBHOOK="${SLACK_WEBHOOK_URL}"

response=$(curl -s -w "\n%{http_code}" "$MONITOR_URL" 2>/dev/null)
http_code=$(echo "$response" | tail -n1)
body=$(echo "$response" | head -n-1)

if [ "$http_code" != "200" ]; then
    # Send alert
    if [ -n "$SLACK_WEBHOOK" ]; then
        curl -X POST "$SLACK_WEBHOOK" \
            -H 'Content-Type: application/json' \
            -d '{"text":"⚠️ Monitor health check failed! HTTP: '"$http_code"'"}' \
            2>/dev/null
    fi
    
    # Try to restart
    systemctl restart mech-monitor || docker restart mech-monitor || pm2 restart mech-monitor
fi
EOF

    chmod +x /tmp/monitor-healthcheck.sh
    sudo mv /tmp/monitor-healthcheck.sh /usr/local/bin/monitor-healthcheck.sh

    # Add to crontab
    (crontab -l 2>/dev/null | grep -v monitor-healthcheck; echo "*/5 * * * * /usr/local/bin/monitor-healthcheck.sh") | crontab -

    print_status "Local health check cron job created"
}

# Main execution
main() {
    print_status "Starting external monitoring setup..."

    # Check environment
    if [ -z "$MONITOR_URL" ]; then
        print_error "MONITOR_URL not set. Please set it to your monitor's health endpoint"
        exit 1
    fi

    # Setup monitoring services
    if [ -n "$UPTIMEROBOT_API_KEY" ]; then
        setup_uptimerobot || print_warning "UptimeRobot setup failed"
    fi

    if [ -n "$PINGDOM_API_KEY" ]; then
        setup_pingdom || print_warning "Pingdom setup failed"
    fi

    if [ -n "$STATUSPAGE_API_KEY" ]; then
        setup_statuspage || print_warning "StatusPage setup failed"
    fi

    # Always setup local health check
    setup_local_healthcheck

    print_status "External monitoring setup complete!"
    print_status "Monitor URL: $MONITOR_URL"
    
    # Show configured monitors
    echo ""
    print_status "Configured monitors:"
    [ -f .uptimerobot_monitor_id ] && print_status "  - UptimeRobot (ID: $(cat .uptimerobot_monitor_id))"
    [ -f .pingdom_check_id ] && print_status "  - Pingdom (ID: $(cat .pingdom_check_id))"
    [ -f .statuspage_component_id ] && print_status "  - StatusPage.io (ID: $(cat .statuspage_component_id))"
    print_status "  - Local cron health check (every 5 minutes)"
}

# Run main function
main "$@"
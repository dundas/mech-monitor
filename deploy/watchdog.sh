#!/bin/bash

# Mech Monitor Watchdog Script
# This script monitors the monitor service and restarts it if needed

MONITOR_URL="http://localhost:3000/health"
SLACK_WEBHOOK="${SLACK_WEBHOOK_URL}"
MAX_RETRIES=3
RETRY_DELAY=10
LOG_FILE="/var/log/mech-monitor-watchdog.log"

# Function to log messages
log_message() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" >> "$LOG_FILE"
}

# Function to send Slack alert
send_slack_alert() {
    local message="$1"
    if [ -n "$SLACK_WEBHOOK" ]; then
        curl -X POST "$SLACK_WEBHOOK" \
            -H 'Content-Type: application/json' \
            -d "{\"text\":\"🔔 Monitor Watchdog: $message\"}" \
            2>/dev/null
    fi
}

# Function to check monitor health
check_monitor_health() {
    response=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$MONITOR_URL")
    if [ "$response" = "200" ]; then
        return 0
    else
        return 1
    fi
}

# Function to restart the monitor
restart_monitor() {
    log_message "Attempting to restart monitor service..."
    
    # Try PM2 first
    if command -v pm2 &> /dev/null; then
        pm2 restart mech-monitor
        if [ $? -eq 0 ]; then
            log_message "Monitor restarted via PM2"
            return 0
        fi
    fi
    
    # Try systemd
    if systemctl is-active --quiet mech-monitor; then
        systemctl restart mech-monitor
        if [ $? -eq 0 ]; then
            log_message "Monitor restarted via systemd"
            return 0
        fi
    fi
    
    # Try Docker
    if docker ps | grep -q mech-monitor; then
        docker restart mech-monitor
        if [ $? -eq 0 ]; then
            log_message "Monitor restarted via Docker"
            return 0
        fi
    fi
    
    log_message "Failed to restart monitor"
    return 1
}

# Main monitoring loop
main() {
    log_message "Watchdog started"
    failure_count=0
    
    while true; do
        if check_monitor_health; then
            if [ $failure_count -gt 0 ]; then
                log_message "Monitor recovered after $failure_count failures"
                send_slack_alert "Monitor service recovered and is healthy again"
                failure_count=0
            fi
        else
            failure_count=$((failure_count + 1))
            log_message "Health check failed (count: $failure_count)"
            
            if [ $failure_count -ge $MAX_RETRIES ]; then
                log_message "Max failures reached, attempting restart"
                send_slack_alert "Monitor service is down, attempting automatic restart"
                
                if restart_monitor; then
                    sleep 30  # Give service time to start
                    if check_monitor_health; then
                        log_message "Monitor successfully restarted"
                        send_slack_alert "Monitor service successfully restarted"
                        failure_count=0
                    else
                        log_message "Monitor restart failed"
                        send_slack_alert "CRITICAL: Monitor service restart failed - manual intervention required"
                    fi
                else
                    send_slack_alert "CRITICAL: Unable to restart monitor service - manual intervention required"
                fi
                
                failure_count=0  # Reset counter after restart attempt
            fi
            
            sleep $RETRY_DELAY
        fi
        
        # Check every 60 seconds when healthy
        sleep 60
    done
}

# Handle signals
trap 'log_message "Watchdog stopped"; exit 0' SIGTERM SIGINT

# Create log file if it doesn't exist
touch "$LOG_FILE"

# Run main function
main
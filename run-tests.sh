#!/bin/bash

# Test runner for Mech Monitor
# Usage: ./run-tests.sh [unit|integration|performance|e2e|all]

set -e

TEST_TYPE="${1:-all}"

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

print_header() {
    echo -e "${BLUE}========================================${NC}"
    echo -e "${BLUE}  $1${NC}"
    echo -e "${BLUE}========================================${NC}"
}

run_unit_tests() {
    print_header "Running Unit Tests"
    npm run test:unit
}

run_integration_tests() {
    print_header "Running Integration Tests"
    npm run test:integration
}

run_performance_tests() {
    print_header "Running Performance Tests"
    # Performance tests might take longer
    jest tests/performance --testTimeout=30000
}

run_e2e_tests() {
    print_header "Running E2E Tests"
    jest tests/e2e --runInBand
}

run_all_tests() {
    print_header "Running All Tests"
    npm test
}

run_coverage() {
    print_header "Running Tests with Coverage"
    npm run test:coverage
}

# Main execution
case $TEST_TYPE in
    unit)
        run_unit_tests
        ;;
    integration)
        run_integration_tests
        ;;
    performance)
        run_performance_tests
        ;;
    e2e)
        run_e2e_tests
        ;;
    coverage)
        run_coverage
        ;;
    all)
        run_all_tests
        ;;
    *)
        echo "Usage: $0 [unit|integration|performance|e2e|coverage|all]"
        echo "  unit        - Run unit tests only"
        echo "  integration - Run integration tests only"
        echo "  performance - Run performance tests only"
        echo "  e2e         - Run end-to-end tests only"
        echo "  coverage    - Run all tests with coverage report"
        echo "  all         - Run all tests (default)"
        exit 1
        ;;
esac

# Show summary
echo ""
print_header "Test Run Complete"
echo -e "${GREEN}Test type: ${TEST_TYPE}${NC}"
echo -e "${GREEN}Timestamp: $(date)${NC}"
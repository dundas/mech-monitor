#!/bin/bash

# Mech Monitor Test Runner Script
# Comprehensive test execution with reporting and error handling

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Print banner
echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}    Mech Monitor Test Suite Runner     ${NC}"
echo -e "${BLUE}========================================${NC}"
echo ""

# Check if Jest is installed
if ! command -v npx &> /dev/null; then
    echo -e "${RED}Error: npx not found. Please install Node.js and npm.${NC}"
    exit 1
fi

# Ensure dependencies are installed
echo -e "${YELLOW}Checking dependencies...${NC}"
if [ ! -d "node_modules" ]; then
    echo -e "${YELLOW}Installing dependencies...${NC}"
    npm install
fi

# Default test mode
TEST_MODE=${1:-"all"}

# Function to run tests with reporting
run_test_suite() {
    local test_type=$1
    local test_path=$2
    local description=$3
    
    echo -e "\n${BLUE}Running $description...${NC}"
    echo "----------------------------------------"
    
    if npm run test:$test_type; then
        echo -e "${GREEN}✓ $description passed${NC}"
        return 0
    else
        echo -e "${RED}✗ $description failed${NC}"
        return 1
    fi
}

# Function to run specific test files
run_specific_tests() {
    local pattern=$1
    local description=$2
    
    echo -e "\n${BLUE}Running $description...${NC}"
    echo "----------------------------------------"
    
    if npx jest "$pattern" --verbose; then
        echo -e "${GREEN}✓ $description passed${NC}"
        return 0
    else
        echo -e "${RED}✗ $description failed${NC}"
        return 1
    fi
}

# Initialize test results
TOTAL_SUITES=0
PASSED_SUITES=0
FAILED_SUITES=0

# Function to track results
track_result() {
    TOTAL_SUITES=$((TOTAL_SUITES + 1))
    if [ $1 -eq 0 ]; then
        PASSED_SUITES=$((PASSED_SUITES + 1))
    else
        FAILED_SUITES=$((FAILED_SUITES + 1))
    fi
}

# Run tests based on mode
case $TEST_MODE in
    "all")
        echo -e "${YELLOW}Running all test suites...${NC}"
        
        # Type checking
        echo -e "\n${BLUE}Running TypeScript type checking...${NC}"
        if npm run typecheck; then
            echo -e "${GREEN}✓ Type checking passed${NC}"
            track_result 0
        else
            echo -e "${RED}✗ Type checking failed${NC}"
            track_result 1
        fi
        
        # Unit tests
        run_test_suite "unit" "tests/unit" "Unit Tests"
        track_result $?
        
        # Integration tests
        run_test_suite "integration" "tests/integration" "Integration Tests"
        track_result $?
        
        # Coverage report
        echo -e "\n${BLUE}Generating coverage report...${NC}"
        if npm run test:coverage -- --silent; then
            echo -e "${GREEN}✓ Coverage report generated${NC}"
            track_result 0
        else
            echo -e "${YELLOW}⚠ Coverage report generation had issues${NC}"
            track_result 1
        fi
        ;;
        
    "unit")
        echo -e "${YELLOW}Running unit tests only...${NC}"
        run_test_suite "unit" "tests/unit" "Unit Tests"
        track_result $?
        ;;
        
    "integration")
        echo -e "${YELLOW}Running integration tests only...${NC}"
        run_test_suite "integration" "tests/integration" "Integration Tests"
        track_result $?
        ;;
        
    "coverage")
        echo -e "${YELLOW}Running tests with coverage...${NC}"
        run_test_suite "coverage" "" "Coverage Tests"
        track_result $?
        ;;
        
    "watch")
        echo -e "${YELLOW}Running tests in watch mode...${NC}"
        npm run test:watch
        exit 0
        ;;
        
    "mongodb")
        echo -e "${YELLOW}Running MongoDB-related tests...${NC}"
        run_specific_tests "mongodb" "MongoDB Tests"
        track_result $?
        ;;
        
    "api")
        echo -e "${YELLOW}Running API endpoint tests...${NC}"
        run_specific_tests "monitor" "API Tests"
        track_result $?
        ;;
        
    "health")
        echo -e "${YELLOW}Running health check tests...${NC}"
        run_specific_tests "health-check" "Health Check Tests"
        track_result $?
        ;;
        
    "heartbeat")
        echo -e "${YELLOW}Running heartbeat tests...${NC}"
        run_specific_tests "heartbeat" "Heartbeat Tests"
        track_result $?
        ;;
        
    "slack")
        echo -e "${YELLOW}Running Slack integration tests...${NC}"
        run_specific_tests "slack" "Slack Integration Tests"
        track_result $?
        ;;
        
    "ci")
        echo -e "${YELLOW}Running CI test suite...${NC}"
        
        # Type checking
        npm run typecheck
        track_result $?
        
        # All tests with coverage
        npm run test:ci
        track_result $?
        ;;
        
    "help"|"-h"|"--help")
        echo "Usage: $0 [TEST_MODE]"
        echo ""
        echo "Available test modes:"
        echo "  all         Run all test suites (default)"
        echo "  unit        Run unit tests only"
        echo "  integration Run integration tests only"
        echo "  coverage    Run tests with coverage report"
        echo "  watch       Run tests in watch mode"
        echo "  ci          Run CI test suite (type check + coverage)"
        echo "  mongodb     Run MongoDB-related tests"
        echo "  api         Run API endpoint tests"
        echo "  health      Run health check tests"
        echo "  heartbeat   Run heartbeat tests"
        echo "  slack       Run Slack integration tests"
        echo "  help        Show this help message"
        echo ""
        echo "Examples:"
        echo "  $0                    # Run all tests"
        echo "  $0 unit              # Run only unit tests"
        echo "  $0 coverage          # Run with coverage"
        echo "  $0 watch             # Interactive watch mode"
        exit 0
        ;;
        
    *)
        echo -e "${RED}Error: Unknown test mode '$TEST_MODE'${NC}"
        echo "Use '$0 help' to see available options."
        exit 1
        ;;
esac

# Print summary
echo ""
echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}           Test Results Summary         ${NC}"
echo -e "${BLUE}========================================${NC}"
echo -e "Total test suites: $TOTAL_SUITES"
echo -e "${GREEN}Passed: $PASSED_SUITES${NC}"
if [ $FAILED_SUITES -gt 0 ]; then
    echo -e "${RED}Failed: $FAILED_SUITES${NC}"
else
    echo -e "${GREEN}Failed: $FAILED_SUITES${NC}"
fi

# Exit with appropriate code
if [ $FAILED_SUITES -eq 0 ]; then
    echo -e "\n${GREEN}🎉 All tests passed!${NC}"
    exit 0
else
    echo -e "\n${RED}❌ Some tests failed.${NC}"
    exit 1
fi
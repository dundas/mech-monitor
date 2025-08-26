/**
 * Test Automation Configuration
 * Configures CI/CD integration, coverage reporting, and quality gates
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

class TestAutomation {
  constructor() {
    this.projectRoot = path.resolve(__dirname, '../..');
    this.coverageThresholds = {
      global: {
        branches: 85,
        functions: 85,
        lines: 85,
        statements: 85,
      },
      'src/lib/*.ts': {
        branches: 90,
        functions: 90,
        lines: 90,
        statements: 90,
      },
      'src/monitor.js': {
        branches: 80,
        functions: 80,
        lines: 80,
        statements: 80,
      },
    };
    this.performanceThresholds = {
      unitTests: 30000,      // 30 seconds max
      integrationTests: 60000, // 1 minute max
      totalTestSuite: 180000,  // 3 minutes max
    };
  }

  /**
   * Run all tests with coverage reporting
   */
  async runFullTestSuite() {
    console.log('🚀 Starting full test suite execution...');
    
    const startTime = Date.now();
    
    try {
      // Run tests with coverage
      const testResult = execSync('npm run test:coverage', {
        cwd: this.projectRoot,
        encoding: 'utf8',
        stdio: 'pipe',
      });
      
      const duration = Date.now() - startTime;
      
      console.log(`✅ Test suite completed in ${duration}ms`);
      
      // Validate performance thresholds
      this.validatePerformance(duration);
      
      // Parse and validate coverage
      await this.validateCoverage();
      
      return {
        success: true,
        duration,
        output: testResult,
      };
      
    } catch (error) {
      console.error('❌ Test suite failed:', error.message);
      return {
        success: false,
        duration: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Run tests by category with timing
   */
  async runTestCategory(category) {
    const categoryCommands = {
      unit: 'npm run test:unit',
      integration: 'npm run test:integration',
      performance: 'npm run test -- --testPathPattern=performance',
      e2e: 'npm run test -- --testPathPattern=e2e',
    };

    const command = categoryCommands[category];
    if (!command) {
      throw new Error(`Unknown test category: ${category}`);
    }

    console.log(`📋 Running ${category} tests...`);
    
    const startTime = Date.now();
    
    try {
      const result = execSync(command, {
        cwd: this.projectRoot,
        encoding: 'utf8',
        stdio: 'pipe',
      });
      
      const duration = Date.now() - startTime;
      const threshold = this.performanceThresholds[`${category}Tests`] || 
                       this.performanceThresholds.unitTests;
      
      if (duration > threshold) {
        console.warn(`⚠️ ${category} tests took ${duration}ms (threshold: ${threshold}ms)`);
      }
      
      return {
        category,
        success: true,
        duration,
        output: result,
      };
      
    } catch (error) {
      return {
        category,
        success: false,
        duration: Date.now() - startTime,
        error: error.message,
      };
    }
  }

  /**
   * Validate test performance against thresholds
   */
  validatePerformance(duration) {
    const threshold = this.performanceThresholds.totalTestSuite;
    
    if (duration > threshold) {
      console.warn(`⚠️ Test suite duration ${duration}ms exceeds threshold ${threshold}ms`);
      return false;
    }
    
    console.log(`✅ Test performance within threshold: ${duration}ms < ${threshold}ms`);
    return true;
  }

  /**
   * Validate code coverage against thresholds
   */
  async validateCoverage() {
    const coveragePath = path.join(this.projectRoot, 'coverage', 'coverage-summary.json');
    
    if (!fs.existsSync(coveragePath)) {
      console.warn('⚠️ Coverage report not found');
      return false;
    }
    
    try {
      const coverageData = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
      const totalCoverage = coverageData.total;
      
      const results = {
        branches: totalCoverage.branches.pct,
        functions: totalCoverage.functions.pct,
        lines: totalCoverage.lines.pct,
        statements: totalCoverage.statements.pct,
      };
      
      const thresholds = this.coverageThresholds.global;
      let passed = true;
      
      for (const [metric, actual] of Object.entries(results)) {
        const required = thresholds[metric];
        if (actual < required) {
          console.error(`❌ ${metric} coverage ${actual}% below threshold ${required}%`);
          passed = false;
        } else {
          console.log(`✅ ${metric} coverage ${actual}% meets threshold ${required}%`);
        }
      }
      
      return passed;
      
    } catch (error) {
      console.error('❌ Failed to validate coverage:', error.message);
      return false;
    }
  }

  /**
   * Generate detailed test report
   */
  async generateTestReport() {
    console.log('📊 Generating comprehensive test report...');
    
    const report = {
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || 'test',
      results: {},
    };
    
    // Run each test category
    const categories = ['unit', 'integration'];
    
    for (const category of categories) {
      try {
        const result = await this.runTestCategory(category);
        report.results[category] = result;
      } catch (error) {
        report.results[category] = {
          category,
          success: false,
          error: error.message,
        };
      }
    }
    
    // Add coverage information
    await this.validateCoverage();
    
    // Save report
    const reportPath = path.join(this.projectRoot, 'test-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    
    console.log(`📄 Test report saved to: ${reportPath}`);
    
    return report;
  }

  /**
   * Check test file quality and standards
   */
  validateTestQuality() {
    console.log('🔍 Validating test quality and standards...');
    
    const testFiles = this.findTestFiles();
    const issues = [];
    
    testFiles.forEach(filePath => {
      const content = fs.readFileSync(filePath, 'utf8');
      const relativePath = path.relative(this.projectRoot, filePath);
      
      // Check for proper test structure
      if (!content.includes('describe(')) {
        issues.push(`${relativePath}: Missing describe blocks`);
      }
      
      if (!content.includes('it(') && !content.includes('test(')) {
        issues.push(`${relativePath}: Missing test cases`);
      }
      
      // Check for proper cleanup
      if (content.includes('beforeEach') && !content.includes('afterEach')) {
        console.warn(`⚠️ ${relativePath}: Consider adding afterEach cleanup`);
      }
      
      // Check for mock cleanup
      if (content.includes('jest.mock') && !content.includes('jest.clearAllMocks')) {
        issues.push(`${relativePath}: Missing mock cleanup`);
      }
      
      // Check for assertion presence
      const expectCount = (content.match(/expect\(/g) || []).length;
      const testCount = (content.match(/(it\(|test\()/g) || []).length;
      
      if (testCount > 0 && expectCount === 0) {
        issues.push(`${relativePath}: No assertions found`);
      }
    });
    
    if (issues.length === 0) {
      console.log('✅ All test files meet quality standards');
      return true;
    } else {
      console.error('❌ Test quality issues found:');
      issues.forEach(issue => console.error(`  - ${issue}`));
      return false;
    }
  }

  /**
   * Find all test files in the project
   */
  findTestFiles() {
    const testDir = path.join(this.projectRoot, 'tests');
    const testFiles = [];
    
    const scanDirectory = (dir) => {
      const items = fs.readdirSync(dir);
      
      items.forEach(item => {
        const itemPath = path.join(dir, item);
        const stat = fs.statSync(itemPath);
        
        if (stat.isDirectory()) {
          scanDirectory(itemPath);
        } else if (item.endsWith('.test.ts') || item.endsWith('.test.js')) {
          testFiles.push(itemPath);
        }
      });
    };
    
    if (fs.existsSync(testDir)) {
      scanDirectory(testDir);
    }
    
    return testFiles;
  }

  /**
   * Set up continuous integration hooks
   */
  setupCIHooks() {
    console.log('⚙️ Setting up CI/CD hooks...');
    
    const preCommitHook = `#!/bin/sh
# Pre-commit hook to run tests
echo "Running pre-commit tests..."

# Run linting
npm run lint
if [ $? -ne 0 ]; then
  echo "❌ Linting failed"
  exit 1
fi

# Run type checking
npm run typecheck
if [ $? -ne 0 ]; then
  echo "❌ Type checking failed"
  exit 1
fi

# Run unit tests
npm run test:unit
if [ $? -ne 0 ]; then
  echo "❌ Unit tests failed"
  exit 1
fi

echo "✅ Pre-commit checks passed"
`;

    const githubWorkflow = `name: Test Suite

on:
  push:
    branches: [ main, develop ]
  pull_request:
    branches: [ main ]

jobs:
  test:
    runs-on: ubuntu-latest
    
    strategy:
      matrix:
        node-version: [18.x, 20.x]
        
    services:
      mongodb:
        image: mongo:6.0
        ports:
          - 27017:27017
    
    steps:
    - uses: actions/checkout@v3
    
    - name: Use Node.js \${{ matrix.node-version }}
      uses: actions/setup-node@v3
      with:
        node-version: \${{ matrix.node-version }}
        cache: 'npm'
    
    - name: Install dependencies
      run: npm ci
    
    - name: Run linting
      run: npm run lint
    
    - name: Run type checking
      run: npm run typecheck
      
    - name: Run tests with coverage
      run: npm run test:ci
      
    - name: Upload coverage to Codecov
      uses: codecov/codecov-action@v3
      with:
        file: ./coverage/lcov.info
`;

    // Save hooks (in a real implementation, these would be created in appropriate locations)
    const hooksDir = path.join(this.projectRoot, '.github', 'workflows');
    
    if (!fs.existsSync(hooksDir)) {
      fs.mkdirSync(hooksDir, { recursive: true });
    }
    
    // Write GitHub Actions workflow
    fs.writeFileSync(path.join(hooksDir, 'test.yml'), githubWorkflow);
    
    console.log('✅ CI/CD hooks configured');
    
    return {
      preCommitHook,
      githubWorkflow,
    };
  }

  /**
   * Run comprehensive quality check
   */
  async runQualityCheck() {
    console.log('🔍 Running comprehensive quality check...');
    
    const results = {
      testQuality: this.validateTestQuality(),
      testResults: null,
      coverage: null,
      performance: null,
    };
    
    // Run full test suite
    const testResults = await this.runFullTestSuite();
    results.testResults = testResults.success;
    results.performance = this.validatePerformance(testResults.duration);
    
    // Validate coverage
    results.coverage = await this.validateCoverage();
    
    const overallSuccess = Object.values(results).every(result => result === true);
    
    console.log('📊 Quality Check Results:');
    console.log(`  Test Quality: ${results.testQuality ? '✅' : '❌'}`);
    console.log(`  Test Results: ${results.testResults ? '✅' : '❌'}`);
    console.log(`  Coverage: ${results.coverage ? '✅' : '❌'}`);
    console.log(`  Performance: ${results.performance ? '✅' : '❌'}`);
    console.log(`  Overall: ${overallSuccess ? '✅ PASS' : '❌ FAIL'}`);
    
    return {
      success: overallSuccess,
      details: results,
    };
  }
}

module.exports = TestAutomation;

// CLI usage
if (require.main === module) {
  const automation = new TestAutomation();
  
  const command = process.argv[2];
  
  switch (command) {
    case 'run':
      automation.runFullTestSuite();
      break;
    case 'quality':
      automation.runQualityCheck();
      break;
    case 'report':
      automation.generateTestReport();
      break;
    case 'setup':
      automation.setupCIHooks();
      break;
    default:
      console.log('Usage: node test-automation.js [run|quality|report|setup]');
  }
}
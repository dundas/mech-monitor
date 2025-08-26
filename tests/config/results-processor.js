/**
 * Custom Test Results Processor
 * Processes Jest test results to generate custom metrics and reports
 */

const fs = require('fs');
const path = require('path');

/**
 * Process test results and generate custom metrics
 */
function processResults(results) {
  const {
    numTotalTests,
    numPassedTests,
    numFailedTests,
    numPendingTests,
    testResults,
    coverageMap,
    startTime,
    success,
  } = results;
  
  const endTime = Date.now();
  const totalDuration = endTime - startTime;
  
  // Calculate performance metrics
  const performanceMetrics = calculatePerformanceMetrics(testResults);
  
  // Calculate coverage metrics
  const coverageMetrics = calculateCoverageMetrics(coverageMap);
  
  // Generate quality metrics
  const qualityMetrics = calculateQualityMetrics(testResults);
  
  // Create comprehensive report
  const report = {
    summary: {
      timestamp: new Date().toISOString(),
      duration: totalDuration,
      success,
      tests: {
        total: numTotalTests,
        passed: numPassedTests,
        failed: numFailedTests,
        pending: numPendingTests,
        successRate: numTotalTests > 0 ? (numPassedTests / numTotalTests * 100).toFixed(2) : 0,
      },
    },
    performance: performanceMetrics,
    coverage: coverageMetrics,
    quality: qualityMetrics,
    details: processTestDetails(testResults),
  };
  
  // Save detailed report
  saveReport(report);
  
  // Log summary to console
  logSummary(report);
  
  // Update global performance tracking
  if (global.__TEST_PERFORMANCE__) {
    global.__TEST_PERFORMANCE__.totalTests = numTotalTests;
    global.__TEST_PERFORMANCE__.failedTests = numFailedTests;
  }
  
  return results;
}

/**
 * Calculate performance metrics from test results
 */
function calculatePerformanceMetrics(testResults) {
  const suiteMetrics = testResults.map(result => {
    const suiteDuration = result.perfStats.end - result.perfStats.start;
    const testCount = result.numPassingTests + result.numFailingTests;
    const avgTestTime = testCount > 0 ? suiteDuration / testCount : 0;
    
    return {
      name: path.basename(result.testFilePath),
      duration: suiteDuration,
      testCount,
      avgTestTime,
      slowTests: result.testResults
        .filter(test => test.duration > 1000) // Tests slower than 1 second
        .map(test => ({
          name: test.title,
          duration: test.duration,
        })),
    };
  });
  
  const totalDuration = suiteMetrics.reduce((sum, suite) => sum + suite.duration, 0);
  const totalTests = suiteMetrics.reduce((sum, suite) => sum + suite.testCount, 0);
  const avgSuiteDuration = suiteMetrics.length > 0 ? totalDuration / suiteMetrics.length : 0;
  const avgTestDuration = totalTests > 0 ? totalDuration / totalTests : 0;
  
  // Find performance bottlenecks
  const slowestSuites = suiteMetrics
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 5);
  
  const allSlowTests = suiteMetrics
    .flatMap(suite => suite.slowTests.map(test => ({ ...test, suite: suite.name })))
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 10);
  
  return {
    totalDuration,
    avgSuiteDuration: Math.round(avgSuiteDuration),
    avgTestDuration: Math.round(avgTestDuration),
    slowestSuites,
    slowTests: allSlowTests,
    performanceGrade: calculatePerformanceGrade(avgTestDuration, totalDuration),
  };
}

/**
 * Calculate coverage metrics from coverage map
 */
function calculateCoverageMetrics(coverageMap) {
  if (!coverageMap) {
    return { available: false };
  }
  
  try {
    const coverage = coverageMap.getCoverageSummary().toJSON();
    
    return {
      available: true,
      lines: {
        total: coverage.lines.total,
        covered: coverage.lines.covered,
        percentage: coverage.lines.pct,
      },
      functions: {
        total: coverage.functions.total,
        covered: coverage.functions.covered,
        percentage: coverage.functions.pct,
      },
      branches: {
        total: coverage.branches.total,
        covered: coverage.branches.covered,
        percentage: coverage.branches.pct,
      },
      statements: {
        total: coverage.statements.total,
        covered: coverage.statements.covered,
        percentage: coverage.statements.pct,
      },
      overall: coverage.lines.pct,
      grade: calculateCoverageGrade(coverage.lines.pct),
    };
  } catch (error) {
    return {
      available: false,
      error: error.message,
    };
  }
}

/**
 * Calculate quality metrics from test results
 */
function calculateQualityMetrics(testResults) {
  let totalAssertions = 0;
  let totalTests = 0;
  let testSuiteErrors = 0;
  let flakyTests = [];
  let categories = {
    unit: 0,
    integration: 0,
    performance: 0,
    e2e: 0,
  };
  
  testResults.forEach(result => {
    totalTests += result.numPassingTests + result.numFailingTests;
    
    // Count test suite errors
    if (result.testExecError) {
      testSuiteErrors++;
    }
    
    // Categorize tests by path
    const testPath = result.testFilePath;
    if (testPath.includes('/unit/')) {
      categories.unit += result.numPassingTests + result.numFailingTests;
    } else if (testPath.includes('/integration/')) {
      categories.integration += result.numPassingTests + result.numFailingTests;
    } else if (testPath.includes('/performance/')) {
      categories.performance += result.numPassingTests + result.numFailingTests;
    } else if (testPath.includes('/e2e/')) {
      categories.e2e += result.numPassingTests + result.numFailingTests;
    }
    
    // Count assertions (approximate based on test results)
    result.testResults.forEach(test => {
      if (test.status === 'passed') {
        // Estimate assertions based on test complexity
        totalAssertions += Math.max(1, Math.floor(test.duration / 100));
      }
    });
    
    // Detect potentially flaky tests (tests that timeout or have inconsistent behavior)
    result.testResults.forEach(test => {
      if (test.status === 'failed' && test.failureMessages.some(msg => msg.includes('timeout'))) {
        flakyTests.push({
          name: test.title,
          suite: path.basename(result.testFilePath),
          reason: 'timeout',
        });
      }
    });
  });
  
  const avgAssertionsPerTest = totalTests > 0 ? (totalAssertions / totalTests).toFixed(1) : 0;
  
  return {
    totalTests,
    totalAssertions,
    avgAssertionsPerTest: parseFloat(avgAssertionsPerTest),
    testSuiteErrors,
    flakyTests,
    categories,
    testDistribution: {
      unit: ((categories.unit / totalTests) * 100).toFixed(1) + '%',
      integration: ((categories.integration / totalTests) * 100).toFixed(1) + '%',
      performance: ((categories.performance / totalTests) * 100).toFixed(1) + '%',
      e2e: ((categories.e2e / totalTests) * 100).toFixed(1) + '%',
    },
    qualityGrade: calculateQualityGrade(totalTests, testSuiteErrors, flakyTests.length),
  };
}

/**
 * Process detailed test information
 */
function processTestDetails(testResults) {
  return testResults.map(result => ({
    file: path.relative(process.cwd(), result.testFilePath),
    duration: result.perfStats.end - result.perfStats.start,
    tests: {
      passed: result.numPassingTests,
      failed: result.numFailingTests,
      pending: result.numPendingTests,
      total: result.numPassingTests + result.numFailingTests + result.numPendingTests,
    },
    failures: result.testResults
      .filter(test => test.status === 'failed')
      .map(test => ({
        name: test.title,
        message: test.failureMessages[0]?.split('\n')[0] || 'Unknown error',
        duration: test.duration,
      })),
    coverage: result.coverage ? {
      lines: result.coverage.lines?.pct || 0,
      functions: result.coverage.functions?.pct || 0,
      branches: result.coverage.branches?.pct || 0,
      statements: result.coverage.statements?.pct || 0,
    } : null,
  }));
}

/**
 * Calculate performance grade based on metrics
 */
function calculatePerformanceGrade(avgTestDuration, totalDuration) {
  if (avgTestDuration < 50 && totalDuration < 30000) return 'A';
  if (avgTestDuration < 100 && totalDuration < 60000) return 'B';
  if (avgTestDuration < 200 && totalDuration < 120000) return 'C';
  if (avgTestDuration < 500 && totalDuration < 300000) return 'D';
  return 'F';
}

/**
 * Calculate coverage grade based on percentage
 */
function calculateCoverageGrade(coveragePercent) {
  if (coveragePercent >= 90) return 'A';
  if (coveragePercent >= 80) return 'B';
  if (coveragePercent >= 70) return 'C';
  if (coveragePercent >= 60) return 'D';
  return 'F';
}

/**
 * Calculate quality grade based on various factors
 */
function calculateQualityGrade(totalTests, testSuiteErrors, flakyTestCount) {
  let score = 100;
  
  // Deduct points for test suite errors
  score -= testSuiteErrors * 10;
  
  // Deduct points for flaky tests
  score -= flakyTestCount * 5;
  
  // Deduct points for insufficient test coverage
  if (totalTests < 50) score -= 20;
  else if (totalTests < 100) score -= 10;
  
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

/**
 * Save comprehensive test report
 */
function saveReport(report) {
  try {
    const reportDir = path.join(process.cwd(), 'test-artifacts');
    
    if (!fs.existsSync(reportDir)) {
      fs.mkdirSync(reportDir, { recursive: true });
    }
    
    // Save JSON report
    const jsonPath = path.join(reportDir, 'test-metrics.json');
    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
    
    // Save simplified report for CI
    const ciReport = {
      success: report.summary.success,
      tests: report.summary.tests,
      duration: report.summary.duration,
      performance: { grade: report.performance.performanceGrade },
      coverage: { grade: report.coverage.grade, percentage: report.coverage.overall },
      quality: { grade: report.quality.qualityGrade },
    };
    
    const ciPath = path.join(reportDir, 'ci-metrics.json');
    fs.writeFileSync(ciPath, JSON.stringify(ciReport, null, 2));
    
  } catch (error) {
    console.error('❌ Failed to save test report:', error);
  }
}

/**
 * Log test summary to console
 */
function logSummary(report) {
  const { summary, performance, coverage, quality } = report;
  
  console.log('\n📊 Test Results Summary:');
  console.log(`   Duration: ${summary.duration}ms`);
  console.log(`   Tests: ${summary.tests.passed}/${summary.tests.total} passed (${summary.tests.successRate}%)`);
  
  if (coverage.available) {
    console.log(`   Coverage: ${coverage.overall}% (Grade: ${coverage.grade})`);
  }
  
  console.log(`   Performance: ${performance.avgTestDuration}ms avg (Grade: ${performance.performanceGrade})`);
  console.log(`   Quality: Grade ${quality.qualityGrade}`);
  
  if (performance.slowTests.length > 0) {
    console.log('\n⚠️ Slow Tests:');
    performance.slowTests.slice(0, 3).forEach(test => {
      console.log(`   ${test.name}: ${test.duration}ms (${test.suite})`);
    });
  }
  
  if (quality.flakyTests.length > 0) {
    console.log('\n🔄 Potentially Flaky Tests:');
    quality.flakyTests.slice(0, 3).forEach(test => {
      console.log(`   ${test.name} (${test.reason})`);
    });
  }
  
  console.log('');
}

module.exports = processResults;
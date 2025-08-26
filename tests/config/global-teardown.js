/**
 * Global Test Teardown
 * Cleanup test environment, close connections, and generate reports
 */

const fs = require('fs');
const path = require('path');

module.exports = async () => {
  console.log('🧹 Starting global test cleanup...');
  
  // Stop MongoDB test server
  if (global.__MONGO_SERVER__) {
    try {
      await global.__MONGO_SERVER__.stop();
      console.log('✅ MongoDB test server stopped');
    } catch (error) {
      console.error('❌ Failed to stop MongoDB test server:', error);
    }
  }
  
  // Generate performance report
  if (global.__TEST_PERFORMANCE__) {
    const testDuration = Date.now() - global.__TEST_START_TIME__;
    const performanceReport = {
      totalDuration: testDuration,
      testStartTime: new Date(global.__TEST_START_TIME__).toISOString(),
      testEndTime: new Date().toISOString(),
      suitePerformance: global.__TEST_PERFORMANCE__.suites,
      totalTests: global.__TEST_PERFORMANCE__.totalTests,
      failedTests: global.__TEST_PERFORMANCE__.failedTests,
      successRate: global.__TEST_PERFORMANCE__.totalTests > 0 ? 
        ((global.__TEST_PERFORMANCE__.totalTests - global.__TEST_PERFORMANCE__.failedTests) / 
         global.__TEST_PERFORMANCE__.totalTests * 100).toFixed(2) : 0,
    };
    
    // Save performance report
    const reportPath = path.join(__dirname, '../../test-artifacts/performance-report.json');
    try {
      fs.writeFileSync(reportPath, JSON.stringify(performanceReport, null, 2));
      console.log(`📊 Performance report saved: ${reportPath}`);
      
      // Log summary
      console.log(`📈 Test Performance Summary:`);
      console.log(`   Total Duration: ${testDuration}ms`);
      console.log(`   Total Tests: ${performanceReport.totalTests}`);
      console.log(`   Success Rate: ${performanceReport.successRate}%`);
    } catch (error) {
      console.error('❌ Failed to save performance report:', error);
    }
  }
  
  // Clean up test artifacts if in CI
  if (process.env.CI) {
    const artifactsDir = path.join(__dirname, '../../test-artifacts');
    if (fs.existsSync(artifactsDir)) {
      const files = fs.readdirSync(artifactsDir);
      files.forEach(file => {
        const filePath = path.join(artifactsDir, file);
        try {
          fs.unlinkSync(filePath);
        } catch (error) {
          console.warn(`⚠️ Could not clean up ${filePath}:`, error.message);
        }
      });
      console.log('🗑️ Test artifacts cleaned up');
    }
  }
  
  // Clean up environment variables
  delete process.env.MONGODB_URI;
  delete process.env.TOKEN_TEST_SERVICE;
  delete process.env.TOKEN_MECH_QUEUE;
  delete process.env.TOKEN_MECH_LLM;
  delete process.env.TOKEN_MECH_INDEXER;
  delete process.env.SLACK_WEBHOOK_URL;
  delete process.env.NOTIFICATION_WEBHOOK;
  
  // Clean up global test variables
  delete global.__MONGO_SERVER__;
  delete global.__MONGO_URI__;
  delete global.__TEST_START_TIME__;
  delete global.__TEST_PERFORMANCE__;
  delete global.__EXTERNAL_SERVICE_MOCKS__;
  
  // Force garbage collection if available
  if (global.gc) {
    global.gc();
    console.log('♻️ Garbage collection performed');
  }
  
  console.log('✅ Global test cleanup complete');
};
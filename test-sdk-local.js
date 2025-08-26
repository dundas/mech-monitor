#!/usr/bin/env node

/**
 * Test the heartbeat SDK locally
 */

const http = require('http');
const SimpleHeartbeatSDK = require('./heartbeat-sdk/index-simple.js');

// Create a mock server to receive heartbeats
const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/functions/v1/heartbeat') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      console.log('📥 Received heartbeat:');
      try {
        const data = JSON.parse(body);
        console.log('  Service:', data.service_id);
        console.log('  Status:', data.status);
        console.log('  CPU:', data.metrics?.cpu);
        console.log('  Memory:', data.metrics?.memory + '%');
        console.log('  Timestamp:', data.timestamp);
        console.log('');
        
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (e) {
        console.error('Failed to parse:', e.message);
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

// Start mock server
const PORT = 8080;
server.listen(PORT, () => {
  console.log('========================================');
  console.log('  Mock Heartbeat Server');
  console.log('========================================');
  console.log(`\n📡 Server listening on http://localhost:${PORT}/functions/v1/heartbeat\n`);
  
  // Start the SDK
  console.log('Starting heartbeat SDK...\n');
  
  const sdk = new SimpleHeartbeatSDK({
    monitorUrl: `http://localhost:${PORT}/functions/v1/heartbeat`,
    serviceId: 'test-service',
    serviceName: 'Test Service',
    healthEndpoint: 'http://localhost:3000/health', // This will fail, that's OK
    interval: 5000, // Every 5 seconds for testing
    debug: true
  });
  
  sdk.start();
  
  // Stop after 30 seconds
  setTimeout(() => {
    console.log('\n✅ Test complete! Stopping...');
    sdk.stop();
    server.close();
    process.exit(0);
  }, 30000);
});

// Handle cleanup
process.on('SIGINT', () => {
  console.log('\nStopping test...');
  server.close();
  process.exit(0);
});
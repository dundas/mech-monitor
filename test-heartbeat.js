#!/usr/bin/env node

/**
 * Test script for heartbeat endpoint
 * Usage: node test-heartbeat.js [endpoint-url]
 */

const https = require('https');
const http = require('http');

const endpoint = process.argv[2] || 'http://localhost:54321/functions/v1/heartbeat';

console.log('Testing heartbeat endpoint:', endpoint);
console.log('');

// Test data
const testData = {
  service_id: 'test-service',
  service_name: 'Test Service',
  timestamp: new Date().toISOString(),
  status: 'healthy',
  metrics: {
    cpu: 45.2,
    memory: 60,
    uptime: 3600
  },
  hostname: 'test-host'
};

console.log('Sending test heartbeat:');
console.log(JSON.stringify(testData, null, 2));
console.log('');

// Make request
const url = new URL(endpoint);
const client = url.protocol === 'https:' ? https : http;
const postData = JSON.stringify(testData);

const options = {
  hostname: url.hostname,
  port: url.port || (url.protocol === 'https:' ? 443 : 80),
  path: url.pathname + url.search,
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

const req = client.request(options, (res) => {
  console.log(`Status: ${res.statusCode}`);
  console.log('Headers:', res.headers);
  console.log('');
  
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Response:');
    try {
      const parsed = JSON.parse(data);
      console.log(JSON.stringify(parsed, null, 2));
      
      if (parsed.success) {
        console.log('\n✅ Test passed!');
      } else {
        console.log('\n❌ Test failed:', parsed.error);
      }
    } catch (e) {
      console.log(data);
      console.log('\n❌ Failed to parse response');
    }
  });
});

req.on('error', (error) => {
  console.error('❌ Request failed:', error.message);
  process.exit(1);
});

req.write(postData);
req.end();
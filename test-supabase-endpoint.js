#!/usr/bin/env node

/**
 * Test script for your Supabase heartbeat endpoint
 */

const https = require('https');

// Your Supabase project
const ENDPOINT = 'https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat';

console.log('========================================');
console.log('  Testing Supabase Heartbeat Endpoint');
console.log('========================================');
console.log('');
console.log('Endpoint:', ENDPOINT);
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
const postData = JSON.stringify(testData);

const url = new URL(ENDPOINT);
const options = {
  hostname: url.hostname,
  port: 443,
  path: url.pathname,
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

const req = https.request(options, (res) => {
  console.log(`Status: ${res.statusCode}`);
  console.log('');
  
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    if (res.statusCode === 404) {
      console.log('❌ Function not deployed yet');
      console.log('');
      console.log('To deploy:');
      console.log('1. Get access token from: https://supabase.com/dashboard/account/tokens');
      console.log('2. Run: export SUPABASE_ACCESS_TOKEN=<token>');
      console.log('3. Run: supabase functions deploy heartbeat --project-ref vpltmayuictwxjqptena --no-verify-jwt');
    } else if (res.statusCode >= 200 && res.statusCode < 300) {
      console.log('Response:', data);
      console.log('');
      console.log('✅ Endpoint is working!');
    } else {
      console.log('Response:', data);
      console.log('');
      console.log('⚠️ Unexpected response');
    }
  });
});

req.on('error', (error) => {
  console.error('❌ Request failed:', error.message);
});

req.write(postData);
req.end();
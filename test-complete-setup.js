#!/usr/bin/env node

/**
 * Test Complete Monitoring Setup
 * Run this after creating tables and deploying Edge Function
 */

const https = require('https');

// Configuration
const EDGE_FUNCTION_URL = 'https://vpltmayuictwxjqptena.supabase.co/functions/v1/heartbeat';
const REST_API_URL = 'https://vpltmayuictwxjqptena.supabase.co/rest/v1/heartbeats';

// Load environment variables
require('dotenv').config();
const API_KEY = process.env.SUPABASE_API_KEY;

// Test data
const testHeartbeat = {
  service_id: `test-${Date.now()}`,
  service_name: 'Test Service',
  status: 'healthy',
  metrics: {
    cpu: Math.round(Math.random() * 100),
    memory: Math.round(Math.random() * 100),
    uptime: 3600
  },
  hostname: require('os').hostname()
};

/**
 * Send heartbeat to Edge Function
 */
async function sendHeartbeat() {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(testHeartbeat);
    
    const url = new URL(EDGE_FUNCTION_URL);
    const options = {
      hostname: url.hostname,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data.length
      }
    };
    
    console.log('📡 Sending heartbeat to Edge Function...');
    console.log(`   URL: ${EDGE_FUNCTION_URL}`);
    console.log(`   Data:`, testHeartbeat);
    
    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.statusCode === 200) {
          console.log('✅ Heartbeat sent successfully!');
          console.log(`   Response: ${body}`);
          resolve(true);
        } else {
          console.error(`❌ Failed to send heartbeat: ${res.statusCode}`);
          console.error(`   Response: ${body}`);
          resolve(false);
        }
      });
    });
    
    req.on('error', (error) => {
      console.error('❌ Request failed:', error.message);
      resolve(false);
    });
    
    req.write(data);
    req.end();
  });
}

/**
 * Query heartbeats from REST API
 */
async function queryHeartbeats() {
  return new Promise((resolve, reject) => {
    const url = new URL(REST_API_URL);
    url.searchParams.append('service_id', `eq.${testHeartbeat.service_id}`);
    url.searchParams.append('limit', '1');
    
    const options = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method: 'GET',
      headers: {
        'apikey': API_KEY,
        'Authorization': `Bearer ${API_KEY}`
      }
    };
    
    console.log('\n🔍 Querying heartbeats from database...');
    console.log(`   URL: ${url.toString()}`);
    
    const req = https.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.statusCode === 200) {
          const data = JSON.parse(body);
          if (data.length > 0) {
            console.log('✅ Heartbeat found in database!');
            console.log('   Record:', JSON.stringify(data[0], null, 2));
          } else {
            console.log('⚠️  No heartbeat found in database');
            console.log('   This might mean the Edge Function isn\'t saving data properly');
          }
          resolve(data);
        } else {
          console.error(`❌ Failed to query database: ${res.statusCode}`);
          console.error(`   Response: ${body}`);
          if (body.includes('heartbeats')) {
            console.error('\n📌 Table might not exist. Create it via dashboard:');
            console.error('   https://supabase.com/dashboard/project/vpltmayuictwxjqptena/sql');
          }
          resolve([]);
        }
      });
    });
    
    req.on('error', (error) => {
      console.error('❌ Query failed:', error.message);
      resolve([]);
    });
    
    req.end();
  });
}

/**
 * Run complete test
 */
async function runTest() {
  console.log('🚀 Testing Complete Monitoring Setup');
  console.log('=====================================\n');
  
  // Check API key
  if (!API_KEY) {
    console.error('❌ SUPABASE_API_KEY not found in .env file');
    process.exit(1);
  }
  
  // Test 1: Send heartbeat
  const sent = await sendHeartbeat();
  
  if (!sent) {
    console.log('\n📌 Edge Function might not be deployed. Deploy via dashboard:');
    console.log('   https://supabase.com/dashboard/project/vpltmayuictwxjqptena/functions');
    console.log('\n   Or the function needs JWT verification disabled');
    return;
  }
  
  // Wait a moment for data to be saved
  console.log('\n⏳ Waiting 2 seconds for data to be saved...');
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  // Test 2: Query database
  const records = await queryHeartbeats();
  
  // Summary
  console.log('\n=====================================');
  console.log('📊 Test Summary:');
  console.log(`   ✅ Edge Function: ${sent ? 'Working' : 'Not Working'}`);
  console.log(`   ✅ Database: ${records.length > 0 ? 'Data Saved' : 'No Data Found'}`);
  
  if (sent && records.length > 0) {
    console.log('\n🎉 Complete setup is working! Your monitoring system is ready.');
    console.log('\n📌 Next steps:');
    console.log('   1. Install heartbeat SDK on your services:');
    console.log('      npm install ./heartbeat-sdk');
    console.log('   2. Configure each service with:');
    console.log('      MONITOR_URL=' + EDGE_FUNCTION_URL);
    console.log('      SERVICE_ID=your-service-name');
  } else {
    console.log('\n⚠️  Setup incomplete. Check the errors above.');
  }
}

// Run the test
runTest().catch(console.error);
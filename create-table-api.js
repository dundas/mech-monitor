#!/usr/bin/env node

const https = require('https');
require('dotenv').config();

const SUPABASE_PROJECT_URL = process.env.SUPABASE_PROJECT_URL;
const SUPABASE_API_KEY = process.env.SUPABASE_API_KEY;
const SUPABASE_ACCESS_TOKEN = process.env.SUPABASE_ACCESS_TOKEN;

// SQL to create the heartbeats table
const createTableSQL = `
-- Create heartbeats table
CREATE TABLE IF NOT EXISTS heartbeats (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  service_id VARCHAR(100) NOT NULL,
  service_name VARCHAR(255),
  timestamp TIMESTAMPTZ DEFAULT NOW(),
  status VARCHAR(50),
  metrics JSONB,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_heartbeats_service_id ON heartbeats(service_id);
CREATE INDEX IF NOT EXISTS idx_heartbeats_timestamp ON heartbeats(timestamp DESC);

-- Enable RLS
ALTER TABLE heartbeats ENABLE ROW LEVEL SECURITY;

-- Allow inserts
CREATE POLICY "Allow inserts" ON heartbeats FOR INSERT WITH CHECK (true);

-- Allow reads
CREATE POLICY "Allow reads" ON heartbeats FOR SELECT USING (true);
`;

async function executeSQL(sql) {
  return new Promise((resolve, reject) => {
    // Use Supabase's SQL execution endpoint
    const projectId = SUPABASE_PROJECT_URL.match(/https:\/\/([^.]+)/)[1];
    
    const options = {
      hostname: 'api.supabase.com',
      path: `/v1/projects/${projectId}/database/query`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SUPABASE_ACCESS_TOKEN}`,
        'Content-Type': 'application/json'
      }
    };

    console.log('Executing SQL via Supabase API...');
    
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode === 200 || res.statusCode === 201) {
          console.log('✅ SQL executed successfully');
          resolve(JSON.parse(data));
        } else {
          console.log(`Status: ${res.statusCode}`);
          console.log(`Response: ${data}`);
          reject(new Error(`Failed with status ${res.statusCode}`));
        }
      });
    });

    req.on('error', reject);
    req.write(JSON.stringify({ query: sql }));
    req.end();
  });
}

async function testTable() {
  // Test if table exists by trying to query it
  const url = new URL(`${SUPABASE_PROJECT_URL}/rest/v1/heartbeats`);
  url.searchParams.append('limit', '1');
  
  return new Promise((resolve) => {
    const options = {
      hostname: url.hostname,
      path: url.pathname + url.search,
      method: 'GET',
      headers: {
        'apikey': SUPABASE_API_KEY,
        'Authorization': `Bearer ${SUPABASE_API_KEY}`
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode === 200) {
          console.log('✅ Table exists and is accessible');
          resolve(true);
        } else {
          console.log('❌ Table not found or not accessible');
          console.log(`Response: ${data}`);
          resolve(false);
        }
      });
    });

    req.on('error', () => resolve(false));
    req.end();
  });
}

async function main() {
  console.log('Creating heartbeats table...\n');
  
  try {
    // Try to execute SQL
    await executeSQL(createTableSQL);
  } catch (error) {
    console.log('\n⚠️  SQL execution via API failed:', error.message);
    console.log('\nTrying alternative approach...\n');
    
    // If API fails, provide manual instructions
    console.log('Please create the table manually:');
    console.log('1. Go to: https://supabase.com/dashboard/project/vpltmayuictwxjqptena/sql');
    console.log('2. Click "New query"');
    console.log('3. Paste the SQL from create-tables.sql');
    console.log('4. Click "Run"\n');
  }
  
  // Test if table exists
  console.log('\nTesting table access...');
  const exists = await testTable();
  
  if (exists) {
    console.log('\n✅ Table setup complete!');
    console.log('\nNext step: Deploy the Edge Function');
    console.log('Run: npm run deploy:function');
  } else {
    console.log('\n📋 Table needs to be created manually via dashboard');
  }
}

main().catch(console.error);
#!/usr/bin/env node

/**
 * Setup script to initialize services in Supabase
 * Run this after setting up the database tables
 */

const https = require('https');
const readline = require('readline');

// Default services configuration
const DEFAULT_SERVICES = [
  {
    service_id: 'mech-llms',
    service_name: 'LLM Service',
    description: 'Language model inference service',
    health_endpoint: 'https://llm.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  },
  {
    service_id: 'mech-indexer',
    service_name: 'Indexer Service',
    description: 'Code indexing and vector search service',
    health_endpoint: 'https://indexer.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  },
  {
    service_id: 'mech-sequences',
    service_name: 'Sequences Service',
    description: 'Workflow orchestration service',
    health_endpoint: 'https://sequences.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  },
  {
    service_id: 'mech-reader',
    service_name: 'Reader Service',
    description: 'Document processing and analysis service',
    health_endpoint: 'https://reader.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  },
  {
    service_id: 'mech-storage',
    service_name: 'Storage Service',
    description: 'File storage and management service',
    health_endpoint: 'https://storage.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  },
  {
    service_id: 'mech-queue',
    service_name: 'Queue Service',
    description: 'Task queue and job processing service',
    health_endpoint: 'https://queue.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  },
  {
    service_id: 'mech-evolve',
    service_name: 'Evolve Service',
    description: 'Dynamic AI agent system',
    health_endpoint: 'https://evolve.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  },
  {
    service_id: 'mech-apps',
    service_name: 'Apps Service',
    description: 'Application management service',
    health_endpoint: 'https://apps.mech.is/health',
    expected_interval_seconds: 60,
    timeout_threshold_seconds: 300,
    is_active: true,
    alert_channels: { slack: true, email: false }
  }
];

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function prompt(question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer);
    });
  });
}

async function supabaseRequest(url, apiKey, path, method, data = null) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const options = {
      hostname: urlObj.hostname,
      port: 443,
      path: `/rest/v1/${path}`,
      method: method,
      headers: {
        'apikey': apiKey,
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      }
    };

    const req = https.request(options, (res) => {
      let responseData = '';
      res.on('data', (chunk) => responseData += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(responseData));
          } catch {
            resolve(responseData);
          }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${responseData}`));
        }
      });
    });

    req.on('error', reject);
    
    if (data) {
      req.write(JSON.stringify(data));
    }
    req.end();
  });
}

async function main() {
  console.log('========================================');
  console.log('  Mech Monitor Services Setup');
  console.log('========================================\n');

  // Get Supabase credentials
  const supabaseUrl = await prompt('Enter Supabase URL: ');
  const supabaseKey = await prompt('Enter Supabase Service Role Key: ');
  
  console.log('\nChecking connection to Supabase...');
  
  try {
    // Test connection by fetching existing services
    const existingServices = await supabaseRequest(
      supabaseUrl, 
      supabaseKey, 
      'services?select=service_id',
      'GET'
    );
    
    console.log(`✓ Connected to Supabase. Found ${existingServices.length} existing services.\n`);
    
    // Ask what to do
    const action = await prompt(
      'What would you like to do?\n' +
      '1. Add all default services\n' +
      '2. Add a custom service\n' +
      '3. View existing services\n' +
      '4. Update a service\n' +
      '5. Exit\n' +
      'Choice (1-5): '
    );
    
    switch (action) {
      case '1':
        // Add all default services
        console.log('\nAdding default services...');
        for (const service of DEFAULT_SERVICES) {
          try {
            // Check if service already exists
            const exists = existingServices.some(s => s.service_id === service.service_id);
            if (exists) {
              console.log(`⚠ Service ${service.service_id} already exists, skipping...`);
              continue;
            }
            
            await supabaseRequest(supabaseUrl, supabaseKey, 'services', 'POST', service);
            console.log(`✓ Added ${service.service_name} (${service.service_id})`);
          } catch (error) {
            console.error(`✗ Failed to add ${service.service_id}: ${error.message}`);
          }
        }
        break;
        
      case '2':
        // Add custom service
        console.log('\nAdding custom service...');
        const customService = {
          service_id: await prompt('Service ID (e.g., my-service): '),
          service_name: await prompt('Service Name: '),
          description: await prompt('Description: '),
          health_endpoint: await prompt('Health Endpoint URL: '),
          expected_interval_seconds: parseInt(await prompt('Expected heartbeat interval (seconds) [60]: ') || '60'),
          timeout_threshold_seconds: parseInt(await prompt('Timeout threshold (seconds) [300]: ') || '300'),
          is_active: true,
          alert_channels: { slack: true, email: false }
        };
        
        try {
          await supabaseRequest(supabaseUrl, supabaseKey, 'services', 'POST', customService);
          console.log(`✓ Added ${customService.service_name}`);
        } catch (error) {
          console.error(`✗ Failed to add service: ${error.message}`);
        }
        break;
        
      case '3':
        // View existing services
        console.log('\nFetching services...');
        const services = await supabaseRequest(
          supabaseUrl,
          supabaseKey,
          'services?order=service_id',
          'GET'
        );
        
        console.log('\nExisting Services:');
        console.log('==================');
        services.forEach(s => {
          console.log(`\n${s.service_name} (${s.service_id})`);
          console.log(`  Status: ${s.is_active ? 'Active' : 'Inactive'}`);
          console.log(`  Health: ${s.health_endpoint || 'No endpoint'}`);
          console.log(`  Timeout: ${s.timeout_threshold_seconds}s`);
        });
        break;
        
      case '4':
        // Update a service
        const serviceId = await prompt('Enter Service ID to update: ');
        const field = await prompt('What to update? (active/endpoint/timeout): ');
        
        let update = {};
        switch (field) {
          case 'active':
            update.is_active = (await prompt('Active? (true/false): ')) === 'true';
            break;
          case 'endpoint':
            update.health_endpoint = await prompt('New health endpoint URL: ');
            break;
          case 'timeout':
            update.timeout_threshold_seconds = parseInt(await prompt('New timeout (seconds): '));
            break;
        }
        
        try {
          await supabaseRequest(
            supabaseUrl,
            supabaseKey,
            `services?service_id=eq.${serviceId}`,
            'PATCH',
            update
          );
          console.log(`✓ Updated ${serviceId}`);
        } catch (error) {
          console.error(`✗ Failed to update: ${error.message}`);
        }
        break;
        
      case '5':
        console.log('Exiting...');
        break;
        
      default:
        console.log('Invalid choice');
    }
    
    // Show next steps
    console.log('\n========================================');
    console.log('Next Steps:');
    console.log('1. Install heartbeat SDK on each service:');
    console.log('   curl -sSL [...]/install.sh | bash');
    console.log('2. Deploy the Edge Function:');
    console.log('   supabase functions deploy health-monitor');
    console.log('3. Monitor at: ' + supabaseUrl);
    console.log('========================================');
    
  } catch (error) {
    console.error('✗ Error:', error.message);
    console.error('\nPlease check your Supabase credentials and try again.');
  }
  
  rl.close();
}

// Run the setup
main().catch(console.error);
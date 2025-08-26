#!/usr/bin/env node

/**
 * Generate secure service tokens for heartbeat authentication
 * These tokens are stored in Supabase Edge Function environment
 * and distributed to services
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// List of services
const SERVICES = [
  'mech-llms',
  'mech-indexer',
  'mech-sequences',
  'mech-reader',
  'mech-storage',
  'mech-queue',
  'mech-evolve',
  'mech-apps'
];

/**
 * Generate a secure random token
 */
function generateToken(length = 32) {
  return crypto.randomBytes(length).toString('hex');
}

/**
 * Generate simple memorable tokens for development
 */
function generateDevToken(service) {
  const timestamp = Date.now().toString(36);
  const random = crypto.randomBytes(4).toString('hex');
  return `${service}-${timestamp}-${random}`;
}

console.log('========================================');
console.log('  Service Token Generator');
console.log('========================================\n');

const args = process.argv.slice(2);
const isDev = args.includes('--dev');
const outputFile = args.find(arg => arg.startsWith('--output='))?.split('=')[1];

const tokens = {};
const envLines = [];

console.log(`Generating ${isDev ? 'development' : 'production'} tokens...\n`);

// Generate tokens for each service
SERVICES.forEach(service => {
  const token = isDev ? generateDevToken(service) : generateToken();
  tokens[service] = token;
  
  const envKey = `TOKEN_${service.toUpperCase().replace(/-/g, '_')}`;
  envLines.push(`${envKey}=${token}`);
  
  console.log(`${service}:`);
  console.log(`  Token: ${token}`);
  console.log(`  Env var: ${envKey}`);
  console.log('');
});

// Generate Supabase Edge Function secrets command
console.log('========================================');
console.log('  Supabase Edge Function Setup');
console.log('========================================\n');
console.log('Run these commands to set up the Edge Function:\n');

SERVICES.forEach(service => {
  const envKey = `TOKEN_${service.toUpperCase().replace(/-/g, '_')}`;
  console.log(`supabase secrets set ${envKey}=${tokens[service]}`);
});

console.log('\n# Or set all at once:');
console.log(`supabase secrets set \\`);
SERVICES.forEach((service, index) => {
  const envKey = `TOKEN_${service.toUpperCase().replace(/-/g, '_')}`;
  const isLast = index === SERVICES.length - 1;
  console.log(`  ${envKey}=${tokens[service]}${isLast ? '' : ' \\'}`);
});

// Save to file if requested
if (outputFile) {
  const content = envLines.join('\n') + '\n';
  fs.writeFileSync(outputFile, content);
  console.log(`\n✓ Tokens saved to ${outputFile}`);
}

// Generate service configuration files
console.log('\n========================================');
console.log('  Service Configuration Files');
console.log('========================================\n');

const configDir = path.join(__dirname, '..', 'service-configs');
if (!fs.existsSync(configDir)) {
  fs.mkdirSync(configDir, { recursive: true });
}

SERVICES.forEach(service => {
  const config = `# Heartbeat configuration for ${service}
# Add this to your service's .env file

# Public endpoint (no Supabase key needed!)
HEARTBEAT_URL=https://your-project.supabase.co/functions/v1/heartbeat-ingest

# Service identification
SERVICE_ID=${service}
SERVICE_NAME=${service.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}

# Service token (keep this secret!)
SERVICE_TOKEN=${tokens[service]}

# Health endpoint (update to match your service)
HEALTH_ENDPOINT=http://localhost:3000/health

# Heartbeat interval (1 minute)
HEARTBEAT_INTERVAL=60000
`;

  const filename = path.join(configDir, `${service}.env`);
  fs.writeFileSync(filename, config);
  console.log(`✓ Created ${service}.env`);
});

console.log('\n========================================');
console.log('  Distribution Instructions');
console.log('========================================\n');
console.log('1. Set tokens in Supabase Edge Function (see commands above)');
console.log('2. Deploy the heartbeat-ingest Edge Function:');
console.log('   supabase functions deploy heartbeat-ingest');
console.log('3. Distribute service-configs/*.env files to each service');
console.log('4. Each service only needs their specific token, not Supabase keys');
console.log('\n✅ Token generation complete!');
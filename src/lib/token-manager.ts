import { ServiceConfig } from '../types';

export interface ServiceTokens {
  [serviceId: string]: string;
}

export class TokenManager {
  private env: any;
  private tokenCache: Map<string, string> = new Map();

  constructor(env: any) {
    this.env = env;
  }

  /**
   * Get GitHub token for a specific service
   * Tokens are stored as Cloudflare secrets in the format: GITHUB_TOKEN_SERVICE_ID
   */
  async getGitHubToken(serviceId: string): Promise<string | null> {
    // Check cache first
    const cached = this.tokenCache.get(serviceId);
    if (cached) return cached;

    // Try to get service-specific token from environment
    const envKey = this.getTokenEnvKey(serviceId);
    const token = this.env[envKey];
    
    if (token) {
      this.tokenCache.set(serviceId, token);
      return token;
    }

    // Try to get from KV store if available
    if (this.env.TOKEN_STORE) {
      try {
        const storedToken = await this.env.TOKEN_STORE.get(`github:${serviceId}`);
        if (storedToken) {
          this.tokenCache.set(serviceId, storedToken);
          return storedToken;
        }
      } catch (error) {
        console.error(`Failed to get token from KV for ${serviceId}:`, error);
      }
    }

    // Fall back to default GitHub token if service doesn't have its own
    const defaultToken = this.env.GITHUB_TOKEN;
    if (defaultToken) {
      console.log(`Using default GitHub token for ${serviceId}`);
      return defaultToken;
    }

    return null;
  }

  /**
   * Store GitHub token for a service (requires KV namespace)
   */
  async storeGitHubToken(serviceId: string, token: string): Promise<boolean> {
    if (!this.env.TOKEN_STORE) {
      console.error('TOKEN_STORE KV namespace not configured');
      return false;
    }

    try {
      // Store in KV with encryption metadata
      await this.env.TOKEN_STORE.put(
        `github:${serviceId}`,
        token,
        {
          metadata: {
            serviceId,
            type: 'github',
            createdAt: new Date().toISOString()
          }
        }
      );
      
      // Update cache
      this.tokenCache.set(serviceId, token);
      
      return true;
    } catch (error) {
      console.error(`Failed to store token for ${serviceId}:`, error);
      return false;
    }
  }

  /**
   * Get webhook URL for a service
   */
  async getWebhookUrl(serviceId: string): Promise<string | null> {
    // Try service-specific webhook
    const envKey = `WEBHOOK_${serviceId.toUpperCase().replace(/-/g, '_')}`;
    const webhook = this.env[envKey];
    
    if (webhook) return webhook;

    // Try from KV store
    if (this.env.TOKEN_STORE) {
      try {
        return await this.env.TOKEN_STORE.get(`webhook:${serviceId}`);
      } catch (error) {
        console.error(`Failed to get webhook from KV for ${serviceId}:`, error);
      }
    }

    // Fall back to default webhook
    return this.env.NOTIFICATION_WEBHOOK || null;
  }

  /**
   * Validate that a service has all required tokens
   */
  async validateServiceTokens(service: ServiceConfig): Promise<{
    valid: boolean;
    missing: string[];
  }> {
    const missing: string[] = [];

    // Check GitHub token if GitHub is enabled
    if (service.github?.enabled) {
      const token = await this.getGitHubToken(service.serviceId);
      if (!token) {
        missing.push('github_token');
      }
    }

    // Check webhook if notifications are configured
    if (service.notifications?.webhookUrl || service.notifications?.slackChannel) {
      const webhook = await this.getWebhookUrl(service.serviceId);
      if (!webhook) {
        missing.push('webhook_url');
      }
    }

    return {
      valid: missing.length === 0,
      missing
    };
  }

  /**
   * Get all configured tokens for a service
   */
  async getServiceCredentials(serviceId: string): Promise<{
    github?: string;
    webhook?: string;
    heartbeatToken?: string;
  }> {
    const credentials: any = {};

    // Get GitHub token
    const githubToken = await this.getGitHubToken(serviceId);
    if (githubToken) {
      credentials.github = githubToken;
    }

    // Get webhook URL
    const webhook = await this.getWebhookUrl(serviceId);
    if (webhook) {
      credentials.webhook = webhook;
    }

    // Get heartbeat token from config
    const service = this.getServiceFromEnv(serviceId);
    if (service?.heartbeatToken) {
      credentials.heartbeatToken = service.heartbeatToken;
    }

    return credentials;
  }

  private getTokenEnvKey(serviceId: string): string {
    // Convert service-id to SERVICE_ID format
    const key = serviceId.toUpperCase().replace(/-/g, '_');
    return `GITHUB_TOKEN_${key}`;
  }

  private getServiceFromEnv(serviceId: string): ServiceConfig | null {
    // This would normally come from config, but we can check env vars
    try {
      const configKey = `CONFIG_${serviceId.toUpperCase().replace(/-/g, '_')}`;
      const config = this.env[configKey];
      return config ? JSON.parse(config) : null;
    } catch {
      return null;
    }
  }

  /**
   * Clear token cache (useful for token rotation)
   */
  clearCache(): void {
    this.tokenCache.clear();
  }

  /**
   * List all available tokens (for debugging)
   */
  async listAvailableTokens(): Promise<string[]> {
    const tokens: string[] = [];
    
    // Check environment variables
    for (const key in this.env) {
      if (key.startsWith('GITHUB_TOKEN_') || key.startsWith('WEBHOOK_')) {
        tokens.push(key);
      }
    }

    // Check KV store if available
    if (this.env.TOKEN_STORE) {
      try {
        const list = await this.env.TOKEN_STORE.list();
        tokens.push(...list.keys.map(k => k.name));
      } catch (error) {
        console.error('Failed to list tokens from KV:', error);
      }
    }

    return tokens;
  }
}
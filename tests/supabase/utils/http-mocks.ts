/**
 * AGENT 5: Mock Infrastructure Builder
 * HTTP client mocks for health checks, Supabase requests, and Slack webhooks
 */

import { IncomingMessage } from 'http';
import { Readable } from 'stream';

// Mock HTTP response class
export class MockHTTPResponse extends Readable {
  statusCode: number;
  headers: Record<string, string>;
  
  constructor(statusCode: number, data: string, headers: Record<string, string> = {}) {
    super();
    this.statusCode = statusCode;
    this.headers = {
      'content-type': 'application/json',
      ...headers
    };
    
    // Push data and end the stream
    this.push(data);
    this.push(null);
  }
}

// HTTP client mock responses
export const mockHTTPResponses = {
  healthCheck: {
    healthy: {
      statusCode: 200,
      data: JSON.stringify({ 
        status: 'healthy', 
        uptime: 3600, 
        timestamp: new Date().toISOString(),
        version: '1.0.0'
      })
    },
    unhealthy: {
      statusCode: 500,
      data: JSON.stringify({ 
        status: 'unhealthy', 
        error: 'Database connection failed' 
      })
    },
    degraded: {
      statusCode: 200,
      data: JSON.stringify({ 
        status: 'degraded', 
        uptime: 3600,
        warnings: ['High memory usage', 'Slow database queries']
      })
    },
    timeout: null, // Will be used to simulate timeout
    networkError: new Error('Network error: ECONNREFUSED')
  },
  supabase: {
    success: {
      statusCode: 201,
      data: JSON.stringify({ status: 'success' })
    },
    authError: {
      statusCode: 401,
      data: JSON.stringify({ 
        error: 'Unauthorized', 
        message: 'Invalid API key' 
      })
    },
    serverError: {
      statusCode: 500,
      data: JSON.stringify({ 
        error: 'Internal Server Error',
        message: 'Database connection failed'
      })
    },
    rateLimit: {
      statusCode: 429,
      data: JSON.stringify({ 
        error: 'Rate limit exceeded',
        retry_after: 60
      })
    }
  },
  slack: {
    success: {
      statusCode: 200,
      data: 'ok'
    },
    webhookError: {
      statusCode: 400,
      data: JSON.stringify({ 
        error: 'invalid_webhook_url' 
      })
    },
    channelError: {
      statusCode: 404,
      data: JSON.stringify({ 
        error: 'channel_not_found' 
      })
    }
  }
};

// HTTP client mock manager
export class HTTPMockManager {
  private requestMocks: Map<string, any> = new Map();
  private requestHistory: Array<{ url: string; method: string; data?: any; timestamp: Date }> = [];

  constructor() {
    this.reset();
  }

  // Set mock response for specific URL pattern
  setMockResponse(urlPattern: string, response: any) {
    this.requestMocks.set(urlPattern, response);
  }

  // Get request history for testing
  getRequestHistory() {
    return [...this.requestHistory];
  }

  // Clear request history
  clearHistory() {
    this.requestHistory = [];
  }

  // Mock http.get
  mockHttpGet(url: string, callback: (res: IncomingMessage) => void) {
    this.requestHistory.push({
      url,
      method: 'GET',
      timestamp: new Date()
    });

    const mockResponse = this.findMockResponse(url);
    
    if (mockResponse === null) {
      // Simulate timeout
      return { on: jest.fn(), end: jest.fn() };
    }
    
    if (mockResponse instanceof Error) {
      // Simulate network error
      const req = { 
        on: jest.fn((event: string, handler: Function) => {
          if (event === 'error') {
            setTimeout(() => handler(mockResponse), 10);
          }
        }),
        end: jest.fn()
      };
      return req;
    }

    // Successful response
    const response = new MockHTTPResponse(
      mockResponse.statusCode,
      mockResponse.data,
      mockResponse.headers
    ) as any;
    
    setTimeout(() => callback(response), 10);
    
    return { on: jest.fn(), end: jest.fn() };
  }

  // Mock https.get
  mockHttpsGet(url: string, callback: (res: IncomingMessage) => void) {
    return this.mockHttpGet(url, callback);
  }

  // Mock http.request
  mockHttpRequest(options: any, callback: (res: IncomingMessage) => void) {
    const url = `${options.protocol || 'http:'}//${options.hostname}:${options.port || 80}${options.path}`;
    
    this.requestHistory.push({
      url,
      method: options.method || 'GET',
      timestamp: new Date()
    });

    const mockResponse = this.findMockResponse(url);
    
    if (mockResponse === null) {
      // Simulate timeout
      return { 
        on: jest.fn(), 
        end: jest.fn(),
        write: jest.fn()
      };
    }
    
    if (mockResponse instanceof Error) {
      // Simulate network error
      const req = { 
        on: jest.fn((event: string, handler: Function) => {
          if (event === 'error') {
            setTimeout(() => handler(mockResponse), 10);
          }
        }),
        end: jest.fn(),
        write: jest.fn()
      };
      return req;
    }

    // Successful response
    const response = new MockHTTPResponse(
      mockResponse.statusCode,
      mockResponse.data,
      mockResponse.headers
    ) as any;
    
    if (callback) {
      setTimeout(() => callback(response), 10);
    }
    
    return { 
      on: jest.fn(), 
      end: jest.fn(),
      write: jest.fn((data: string) => {
        // Store request data
        const lastRequest = this.requestHistory[this.requestHistory.length - 1];
        if (lastRequest) {
          lastRequest.data = data;
        }
      })
    };
  }

  // Mock https.request
  mockHttpsRequest(options: any, callback: (res: IncomingMessage) => void) {
    return this.mockHttpRequest(options, callback);
  }

  private findMockResponse(url: string) {
    // Try exact match first
    if (this.requestMocks.has(url)) {
      return this.requestMocks.get(url);
    }

    // Try pattern matching
    for (const [pattern, response] of this.requestMocks.entries()) {
      if (url.includes(pattern)) {
        return response;
      }
    }

    // Default to healthy response for health checks
    if (url.includes('/health')) {
      return mockHTTPResponses.healthCheck.healthy;
    }

    // Default to success for Supabase
    if (url.includes('supabase.co')) {
      return mockHTTPResponses.supabase.success;
    }

    // Default to success for Slack
    if (url.includes('hooks.slack.com')) {
      return mockHTTPResponses.slack.success;
    }

    // Unknown URL - return error
    return new Error(`No mock configured for URL: ${url}`);
  }

  reset() {
    this.requestMocks.clear();
    this.requestHistory = [];
    
    // Set up default mocks
    this.setMockResponse('http://localhost:3000/health', mockHTTPResponses.healthCheck.healthy);
    this.setMockResponse('https://test-project.supabase.co', mockHTTPResponses.supabase.success);
    this.setMockResponse('https://hooks.slack.com', mockHTTPResponses.slack.success);
  }
}

// Fetch API mock for Deno Edge Function testing
export class FetchMockManager {
  private mockResponses: Map<string, any> = new Map();
  private requestHistory: Array<{ url: string; init?: RequestInit; timestamp: Date }> = [];

  constructor() {
    this.reset();
  }

  setMockResponse(urlPattern: string, response: any) {
    this.mockResponses.set(urlPattern, response);
  }

  getRequestHistory() {
    return [...this.requestHistory];
  }

  clearHistory() {
    this.requestHistory = [];
  }

  // Mock fetch function
  mockFetch(url: string | URL, init?: RequestInit): Promise<Response> {
    const urlString = url.toString();
    
    this.requestHistory.push({
      url: urlString,
      init,
      timestamp: new Date()
    });

    return new Promise((resolve, reject) => {
      const mockResponse = this.findMockResponse(urlString);
      
      if (mockResponse instanceof Error) {
        setTimeout(() => reject(mockResponse), 10);
        return;
      }
      
      if (mockResponse === null) {
        // Simulate timeout
        setTimeout(() => reject(new Error('Request timeout')), 10000);
        return;
      }

      // Create mock Response
      const response = new Response(mockResponse.data, {
        status: mockResponse.statusCode,
        statusText: mockResponse.statusText || 'OK',
        headers: mockResponse.headers || {}
      });

      setTimeout(() => resolve(response), mockResponse.delay || 10);
    });
  }

  private findMockResponse(url: string) {
    // Try exact match first
    if (this.mockResponses.has(url)) {
      return this.mockResponses.get(url);
    }

    // Try pattern matching
    for (const [pattern, response] of this.mockResponses.entries()) {
      if (url.includes(pattern)) {
        return response;
      }
    }

    // Default responses based on URL patterns
    if (url.includes('/health')) {
      return {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      };
    }

    if (url.includes('supabase.co')) {
      return {
        statusCode: 200,
        data: JSON.stringify({ status: 'success' })
      };
    }

    if (url.includes('hooks.slack.com')) {
      return {
        statusCode: 200,
        data: 'ok'
      };
    }

    return new Error(`No mock configured for URL: ${url}`);
  }

  reset() {
    this.mockResponses.clear();
    this.requestHistory = [];
  }
}

// Scenario-based mock setups
export const setupHealthCheckScenarios = (httpMock: HTTPMockManager, fetchMock: FetchMockManager) => {
  return {
    allHealthy: () => {
      httpMock.setMockResponse('/health', mockHTTPResponses.healthCheck.healthy);
      fetchMock.setMockResponse('/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy', uptime: 3600 })
      });
    },
    
    someUnhealthy: () => {
      httpMock.setMockResponse('http://localhost:3000/health', mockHTTPResponses.healthCheck.healthy);
      httpMock.setMockResponse('http://localhost:8000/health', mockHTTPResponses.healthCheck.unhealthy);
      fetchMock.setMockResponse('http://localhost:3000/health', {
        statusCode: 200,
        data: JSON.stringify({ status: 'healthy' })
      });
      fetchMock.setMockResponse('http://localhost:8000/health', {
        statusCode: 500,
        data: JSON.stringify({ status: 'unhealthy', error: 'Database connection failed' })
      });
    },
    
    networkTimeout: () => {
      httpMock.setMockResponse('/health', null); // Timeout
      fetchMock.setMockResponse('/health', null); // Timeout
    },
    
    networkError: () => {
      httpMock.setMockResponse('/health', mockHTTPResponses.healthCheck.networkError);
      fetchMock.setMockResponse('/health', new Error('Network error'));
    }
  };
};

// Export singleton instances
export const httpMockManager = new HTTPMockManager();
export const fetchMockManager = new FetchMockManager();

// Setup function for all HTTP mocks
export const setupHTTPMocks = () => {
  const scenarios = setupHealthCheckScenarios(httpMockManager, fetchMockManager);
  
  // Default to healthy scenario
  scenarios.allHealthy();
  
  return {
    http: httpMockManager,
    fetch: fetchMockManager,
    scenarios
  };
};

// Cleanup function
export const cleanupHTTPMocks = () => {
  httpMockManager.reset();
  fetchMockManager.reset();
};
// Test helper functions for common testing patterns

// Time manipulation helpers
export const addMinutes = (date: Date, minutes: number): Date => {
  return new Date(date.getTime() + minutes * 60 * 1000);
};

export const addSeconds = (date: Date, seconds: number): Date => {
  return new Date(date.getTime() + seconds * 1000);
};

// MongoDB test helpers
export const waitForMongoCalls = (expectedCount: number = 1): Promise<void> => {
  return new Promise((resolve) => {
    const checkCalls = () => {
      if ((global.fetch as jest.Mock).mock.calls.length >= expectedCount) {
        resolve();
      } else {
        setTimeout(checkCalls, 10);
      }
    };
    checkCalls();
  });
};

export const getLastMongoCall = () => {
  const calls = (global.fetch as jest.Mock).mock.calls;
  return calls[calls.length - 1];
};

export const getMongoCallBody = (callIndex: number = -1) => {
  const calls = (global.fetch as jest.Mock).mock.calls;
  const call = callIndex === -1 ? calls[calls.length - 1] : calls[callIndex];
  return JSON.parse(call[1].body);
};

export const expectMongoCall = (action: string, collection: string) => {
  const body = getMongoCallBody();
  expect(body).toMatchObject({
    collection,
    database: expect.any(String),
    dataSource: expect.any(String),
  });
  
  const url = getLastMongoCall()[0];
  expect(url).toContain(`/action/${action}`);
};

// Async testing helpers
export const flushPromises = (): Promise<void> => {
  return new Promise(resolve => setImmediate(resolve));
};

// Error simulation helpers
export const createNetworkError = (message: string = 'Network Error') => {
  const error = new Error(message);
  error.name = 'NetworkError';
  return error;
};

export const createTimeoutError = () => {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
};

// Jest custom matchers
declare global {
  namespace jest {
    interface Matchers<R> {
      toBeWithinTimeRange(startTime: Date, endTime: Date): R;
      toHaveValidHeartbeat(): R;
      toHaveValidIncident(): R;
    }
  }
}

// Custom Jest matchers
export const customMatchers = {
  toBeWithinTimeRange(received: Date, startTime: Date, endTime: Date) {
    const pass = received >= startTime && received <= endTime;
    
    if (pass) {
      return {
        message: () => `Expected date ${received.toISOString()} not to be within range ${startTime.toISOString()} - ${endTime.toISOString()}`,
        pass: true,
      };
    } else {
      return {
        message: () => `Expected date ${received.toISOString()} to be within range ${startTime.toISOString()} - ${endTime.toISOString()}`,
        pass: false,
      };
    }
  },

  toHaveValidHeartbeat(received: any) {
    const requiredFields = ['serviceId', 'status', 'timestamp', 'receivedAt', 'latency', 'metrics'];
    const missingFields = requiredFields.filter(field => !(field in received));
    
    if (missingFields.length === 0) {
      return {
        message: () => `Expected heartbeat to be invalid`,
        pass: true,
      };
    } else {
      return {
        message: () => `Expected heartbeat to have fields: ${missingFields.join(', ')}`,
        pass: false,
      };
    }
  },

  toHaveValidIncident(received: any) {
    const requiredFields = ['serviceId', 'incidentType', 'status', 'severity', 'detectedAt', 'detectedBy', 'errorDetails'];
    const missingFields = requiredFields.filter(field => !(field in received));
    
    if (missingFields.length === 0) {
      return {
        message: () => `Expected incident to be invalid`,
        pass: true,
      };
    } else {
      return {
        message: () => `Expected incident to have fields: ${missingFields.join(', ')}`,
        pass: false,
      };
    }
  },
};

// Test data validation helpers
export const isValidDate = (date: any): boolean => {
  return date instanceof Date && !isNaN(date.getTime());
};

export const isValidServiceId = (serviceId: any): boolean => {
  return typeof serviceId === 'string' && serviceId.length > 0;
};

export const isValidStatus = (status: any, validStatuses: string[]): boolean => {
  return typeof status === 'string' && validStatuses.includes(status);
};

// Mock response builders
export class ResponseBuilder {
  private data: any;
  private options: any;

  constructor(data: any = {}) {
    this.data = data;
    this.options = { ok: true, status: 200, statusText: 'OK' };
  }

  withStatus(status: number, statusText?: string): ResponseBuilder {
    this.options.status = status;
    this.options.statusText = statusText || this.options.statusText;
    this.options.ok = status >= 200 && status < 300;
    return this;
  }

  withError(message: string): ResponseBuilder {
    this.data = { error: message };
    this.options.ok = false;
    return this;
  }

  withDelay(ms: number): ResponseBuilder {
    const originalBuild = this.build.bind(this);
    this.build = () => new Promise(resolve => setTimeout(() => resolve(originalBuild()), ms));
    return this;
  }

  build(): Response | Promise<Response> {
    return {
      ok: this.options.ok,
      status: this.options.status,
      statusText: this.options.statusText,
      json: async () => this.data,
      text: async () => typeof this.data === 'string' ? this.data : JSON.stringify(this.data),
      headers: new Headers(),
    } as Response;
  }
}

// Database state helpers for integration tests
export class DatabaseState {
  private state: Map<string, any[]> = new Map();

  addDocument(collection: string, document: any): void {
    if (!this.state.has(collection)) {
      this.state.set(collection, []);
    }
    this.state.get(collection)?.push({ ...document, _id: this.generateId() });
  }

  findDocuments(collection: string, filter: any = {}): any[] {
    const documents = this.state.get(collection) || [];
    if (Object.keys(filter).length === 0) {
      return documents;
    }
    
    return documents.filter(doc => {
      return Object.entries(filter).every(([key, value]) => {
        if (typeof value === 'object' && value !== null && '$in' in value) {
          return (value as any).$in.includes(doc[key]);
        }
        return doc[key] === value;
      });
    });
  }

  updateDocument(collection: string, filter: any, update: any): boolean {
    const documents = this.state.get(collection) || [];
    const docIndex = documents.findIndex(doc => 
      Object.entries(filter).every(([key, value]) => doc[key] === value)
    );
    
    if (docIndex >= 0) {
      documents[docIndex] = { ...documents[docIndex], ...update };
      return true;
    }
    return false;
  }

  clear(): void {
    this.state.clear();
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }
}

// Performance testing helpers
export const measureExecutionTime = async (fn: () => Promise<any>): Promise<{ result: any, duration: number }> => {
  const start = performance.now();
  const result = await fn();
  const end = performance.now();
  return { result, duration: end - start };
};
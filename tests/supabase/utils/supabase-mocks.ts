/**
 * AGENT 5: Mock Infrastructure Builder
 * Comprehensive Supabase Client Mocks for Node.js and Deno environments
 */

// Universal Supabase client mock that works in both Node.js and Deno
export interface MockSupabaseResponse<T = any> {
  data: T | null;
  error: Error | null;
}

export interface MockSupabaseQuery {
  select: jest.Mock;
  insert: jest.Mock;
  update: jest.Mock;
  delete: jest.Mock;
  eq: jest.Mock;
  gte: jest.Mock;
  lt: jest.Mock;
  order: jest.Mock;
  limit: jest.Mock;
  single: jest.Mock;
}

export class MockSupabaseClient {
  private mockData: Record<string, any[]> = {};
  private mockErrors: Record<string, Error | null> = {};
  
  constructor() {
    this.resetMocks();
  }

  resetMocks() {
    this.mockData = {
      services: [
        {
          id: 'service-1-uuid',
          service_id: 'mech-frontend',
          service_name: 'Frontend Service',
          health_endpoint: 'http://localhost:3000/health',
          expected_interval_seconds: 60,
          timeout_threshold_seconds: 300,
          is_active: true,
          alert_channels: { slack: true, email: false },
          metadata: {},
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        },
        {
          id: 'service-2-uuid',
          service_id: 'mech-api',
          service_name: 'API Service',
          health_endpoint: 'http://localhost:8000/health',
          expected_interval_seconds: 60,
          timeout_threshold_seconds: 180,
          is_active: true,
          alert_channels: { slack: true, email: true },
          metadata: {},
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }
      ],
      heartbeats: [
        {
          id: 'heartbeat-1-uuid',
          service_id: 'mech-frontend',
          service_name: 'Frontend Service',
          timestamp: new Date().toISOString(),
          status: 'healthy',
          health_check: {
            statusCode: 200,
            responseTime: 45,
            data: { status: 'ok', uptime: 3600 }
          },
          metrics: {
            cpu: { usage: 15, cores: 4, loadAverage: { '1m': 0.5, '5m': 0.8, '15m': 1.2 } },
            memory: { total: 8589934592, used: 4294967296, free: 4294967296, percentage: 50 },
            uptime: 86400,
            processUptime: 3600
          },
          metadata: {
            hostname: 'test-host',
            platform: 'linux',
            arch: 'x64',
            node_version: 'v18.17.0'
          },
          created_at: new Date().toISOString()
        }
      ],
      incidents: []
    };
    this.mockErrors = {};
  }

  setMockData(table: string, data: any[]) {
    this.mockData[table] = data;
  }

  setMockError(table: string, error: Error | null) {
    this.mockErrors[table] = error;
  }

  from(table: string): MockSupabaseQuery {
    const self = this;
    let currentData = [...(this.mockData[table] || [])];
    let currentError = this.mockErrors[table];
    let filters: Record<string, any> = {};
    let orderBy: { column: string; ascending: boolean } | null = null;
    let limitCount: number | null = null;
    let shouldReturnSingle = false;

    const applyFilters = (data: any[]) => {
      let filtered = [...data];
      
      // Apply filters
      Object.keys(filters).forEach(key => {
        const filterValue = filters[key];
        if (filterValue.type === 'eq') {
          filtered = filtered.filter(item => item[key] === filterValue.value);
        } else if (filterValue.type === 'gte') {
          filtered = filtered.filter(item => new Date(item[key]) >= new Date(filterValue.value));
        } else if (filterValue.type === 'lt') {
          filtered = filtered.filter(item => new Date(item[key]) < new Date(filterValue.value));
        }
      });

      // Apply ordering
      if (orderBy) {
        filtered.sort((a, b) => {
          const aVal = a[orderBy!.column];
          const bVal = b[orderBy!.column];
          if (orderBy!.ascending) {
            return aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
          } else {
            return aVal < bVal ? 1 : aVal > bVal ? -1 : 0;
          }
        });
      }

      // Apply limit
      if (limitCount !== null) {
        filtered = filtered.slice(0, limitCount);
      }

      return filtered;
    };

    const query: MockSupabaseQuery = {
      select: jest.fn().mockImplementation((columns = '*') => {
        return query;
      }),

      insert: jest.fn().mockImplementation((data) => {
        const insertData = Array.isArray(data) ? data : [data];
        insertData.forEach(item => {
          const newItem = {
            id: `${table}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            ...item,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          currentData.push(newItem);
        });
        
        return {
          select: jest.fn().mockResolvedValue({
            data: shouldReturnSingle ? insertData[0] : insertData,
            error: currentError
          })
        };
      }),

      update: jest.fn().mockImplementation((updateData) => {
        const filtered = applyFilters(currentData);
        const updatedItems = filtered.map(item => ({
          ...item,
          ...updateData,
          updated_at: new Date().toISOString()
        }));

        // Update original data
        filtered.forEach(item => {
          const index = currentData.findIndex(d => d.id === item.id);
          if (index !== -1) {
            currentData[index] = { ...currentData[index], ...updateData, updated_at: new Date().toISOString() };
          }
        });

        return Promise.resolve({
          data: shouldReturnSingle ? updatedItems[0] : updatedItems,
          error: currentError
        });
      }),

      delete: jest.fn().mockImplementation(() => {
        const filtered = applyFilters(currentData);
        const deletedItems = [...filtered];
        
        // Remove from original data
        filtered.forEach(item => {
          const index = currentData.findIndex(d => d.id === item.id);
          if (index !== -1) {
            currentData.splice(index, 1);
          }
        });

        return Promise.resolve({
          data: shouldReturnSingle ? deletedItems[0] : deletedItems,
          error: currentError
        });
      }),

      eq: jest.fn().mockImplementation((column, value) => {
        filters[column] = { type: 'eq', value };
        return query;
      }),

      gte: jest.fn().mockImplementation((column, value) => {
        filters[column] = { type: 'gte', value };
        return query;
      }),

      lt: jest.fn().mockImplementation((column, value) => {
        filters[column] = { type: 'lt', value };
        return query;
      }),

      order: jest.fn().mockImplementation((column, options = { ascending: true }) => {
        orderBy = { column, ascending: options.ascending };
        return query;
      }),

      limit: jest.fn().mockImplementation((count) => {
        limitCount = count;
        return query;
      }),

      single: jest.fn().mockImplementation(() => {
        shouldReturnSingle = true;
        const filtered = applyFilters(currentData);
        return Promise.resolve({
          data: filtered[0] || null,
          error: currentError
        });
      })
    };

    // Default behavior for select queries
    (query.select as jest.Mock).mockResolvedValue({
      data: applyFilters(currentData),
      error: currentError
    });

    return query;
  }

  // Utility methods for testing
  getTableData(table: string) {
    return this.mockData[table] || [];
  }

  clearTable(table: string) {
    this.mockData[table] = [];
  }

  addToTable(table: string, item: any) {
    if (!this.mockData[table]) {
      this.mockData[table] = [];
    }
    this.mockData[table].push({
      id: `${table}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      ...item,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
  }

  simulateError(table: string, error: Error) {
    this.mockErrors[table] = error;
  }

  clearErrors() {
    this.mockErrors = {};
  }
}

// Export singleton instance
export const mockSupabase = new MockSupabaseClient();

// Create mock client factory
export const createClient = jest.fn(() => mockSupabase);

// Deno-compatible mock (for Edge Function testing)
export const createDenoSupabaseMock = () => {
  // Similar to above but adapted for Deno's testing framework
  return {
    from: (table: string) => mockSupabase.from(table)
  };
};

// Mock environment variables
export const mockSupabaseEnv = {
  SUPABASE_URL: 'https://test-project.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  SLACK_WEBHOOK_URL: 'https://hooks.slack.com/test-webhook'
};
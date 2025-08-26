/**
 * AGENT 5: Mock Infrastructure Builder
 * System-level mocks for os, PM2, and process management
 */

// Mock os module for consistent system metrics
export const mockOs = {
  cpus: jest.fn(() => [
    { times: { user: 1000, nice: 0, sys: 500, idle: 8000, irq: 0 } },
    { times: { user: 1100, nice: 0, sys: 450, idle: 7900, irq: 0 } },
    { times: { user: 950, nice: 0, sys: 600, idle: 8100, irq: 0 } },
    { times: { user: 1050, nice: 0, sys: 520, idle: 8000, irq: 0 } }
  ]),
  totalmem: jest.fn(() => 8589934592), // 8GB
  freemem: jest.fn(() => 4294967296),  // 4GB free
  loadavg: jest.fn(() => [0.5, 0.8, 1.2]),
  hostname: jest.fn(() => 'test-hostname'),
  platform: jest.fn(() => 'linux'),
  arch: jest.fn(() => 'x64'),
  uptime: jest.fn(() => 86400) // 1 day uptime
};

// Mock PM2 process list data
export const mockPM2ProcessList = [
  {
    pm_id: 0,
    name: 'mech-frontend',
    pm2_env: {
      status: 'online',
      restart_time: 0,
      instances: 1
    },
    monit: {
      cpu: 15,
      memory: 52428800 // 50MB
    }
  },
  {
    pm_id: 1,
    name: 'mech-api',
    pm2_env: {
      status: 'online',
      restart_time: 2,
      instances: 4
    },
    monit: {
      cpu: 25,
      memory: 104857600 // 100MB
    }
  },
  {
    pm_id: 2,
    name: 'heartbeat-sdk',
    pm2_env: {
      status: 'online',
      restart_time: 0,
      instances: 1
    },
    monit: {
      cpu: 5,
      memory: 20971520 // 20MB
    }
  }
];

// Mock child_process execSync for PM2 commands
export const mockExecSync = jest.fn((command: string) => {
  if (command === 'pm2 jlist') {
    return JSON.stringify(mockPM2ProcessList);
  }
  throw new Error(`Unmocked command: ${command}`);
});

// Process environment mock
export const mockProcessEnv = {
  PM2_HOME: '/home/user/.pm2',
  pm_id: '2', // Simulating running as PM2 process ID 2
  NODE_ENV: 'test',
  SERVICE_ID: 'test-service',
  SERVICE_NAME: 'Test Service',
  SUPABASE_URL: 'https://test-project.supabase.co',
  SUPABASE_ANON_KEY: 'test-anon-key',
  HEALTH_ENDPOINT: 'http://localhost:3000/health',
  HEARTBEAT_INTERVAL: '60000',
  DEBUG: 'true'
};

// Mock process object with signal handling
export const mockProcess = {
  env: mockProcessEnv,
  version: 'v18.17.0',
  on: jest.fn(),
  exit: jest.fn(),
  kill: jest.fn()
};

// System metrics utilities
export class SystemMetricsGenerator {
  private baseMetrics = {
    cpu: {
      usage: 15,
      cores: 4,
      loadAverage: { '1m': 0.5, '5m': 0.8, '15m': 1.2 }
    },
    memory: {
      total: 8589934592,
      used: 4294967296,
      free: 4294967296,
      percentage: 50
    },
    uptime: 86400,
    processUptime: 3600
  };

  // Generate realistic system metrics with optional variations
  generateMetrics(variations: Partial<typeof this.baseMetrics> = {}) {
    return {
      ...this.baseMetrics,
      ...variations,
      timestamp: new Date().toISOString()
    };
  }

  // Generate high CPU usage scenario
  generateHighCPUMetrics() {
    return this.generateMetrics({
      cpu: {
        usage: 85,
        cores: 4,
        loadAverage: { '1m': 3.2, '5m': 2.8, '15m': 2.1 }
      }
    });
  }

  // Generate high memory usage scenario
  generateHighMemoryMetrics() {
    return this.generateMetrics({
      memory: {
        total: 8589934592,
        used: 7516192768, // ~87.5% usage
        free: 1073741824,
        percentage: 87
      }
    });
  }

  // Generate degraded system scenario
  generateDegradedMetrics() {
    return this.generateMetrics({
      cpu: {
        usage: 95,
        cores: 4,
        loadAverage: { '1m': 8.5, '5m': 7.2, '15m': 6.1 }
      },
      memory: {
        total: 8589934592,
        used: 8053063680, // ~93.75% usage
        free: 536870912,
        percentage: 93
      }
    });
  }
}

// PM2 utilities
export class PM2MockManager {
  private processes = [...mockPM2ProcessList];

  setProcessStatus(nameOrId: string | number, status: 'online' | 'stopped' | 'errored') {
    const process = this.findProcess(nameOrId);
    if (process) {
      process.pm2_env.status = status;
    }
  }

  setProcessMetrics(nameOrId: string | number, cpu: number, memory: number) {
    const process = this.findProcess(nameOrId);
    if (process) {
      process.monit = { cpu, memory };
    }
  }

  incrementRestarts(nameOrId: string | number) {
    const process = this.findProcess(nameOrId);
    if (process) {
      process.pm2_env.restart_time += 1;
    }
  }

  private findProcess(nameOrId: string | number) {
    return this.processes.find(p => 
      p.name === nameOrId || p.pm_id === parseInt(nameOrId.toString())
    );
  }

  getProcessList() {
    return JSON.stringify(this.processes);
  }

  reset() {
    this.processes = [...mockPM2ProcessList];
  }

  addProcess(process: typeof mockPM2ProcessList[0]) {
    this.processes.push(process);
  }

  removeProcess(nameOrId: string | number) {
    const index = this.processes.findIndex(p => 
      p.name === nameOrId || p.pm_id === parseInt(nameOrId.toString())
    );
    if (index !== -1) {
      this.processes.splice(index, 1);
    }
  }
}

// Export singleton instances
export const systemMetricsGenerator = new SystemMetricsGenerator();
export const pm2MockManager = new PM2MockManager();

// Setup function to mock all system modules
export const setupSystemMocks = () => {
  // Update execSync mock to use PM2MockManager
  mockExecSync.mockImplementation((command: string) => {
    if (command === 'pm2 jlist') {
      return pm2MockManager.getProcessList();
    }
    throw new Error(`Unmocked command: ${command}`);
  });

  // Mock process environment
  process.env = { ...process.env, ...mockProcessEnv };

  return {
    os: mockOs,
    execSync: mockExecSync,
    process: mockProcess,
    metricsGenerator: systemMetricsGenerator,
    pm2Manager: pm2MockManager
  };
};

// Cleanup function
export const cleanupSystemMocks = () => {
  jest.clearAllMocks();
  pm2MockManager.reset();
  
  // Reset os mocks to default values
  Object.values(mockOs).forEach(mock => {
    if (jest.isMockFunction(mock)) {
      mock.mockReset();
    }
  });
};
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    testTimeout: 60_000,
    hookTimeout: 180_000, // first run downloads the MongoDB binary for integration tests
    fileParallelism: false, // integration suites share one in-memory replica set
    env: {
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-0001',
      JWT_REFRESH_SECRET: 'test-refresh-secret-test-refresh-secret-0001',
      RATE_LIMIT_DISABLED: 'true',
      LOG_LEVEL: 'silent'
    }
  }
});

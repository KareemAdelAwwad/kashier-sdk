import { defineConfig } from 'vitest/config';

const normalizedArgs = process.argv.slice(2).map((arg) => arg.replace(/\\/g, '/'));
const isRuntime = normalizedArgs.some((arg) => arg.includes('test/runtime'));
const isIntegration = normalizedArgs.some((arg) => arg.includes('test/integration'));

const include = isRuntime
  ? ['test/runtime/**/*.test.ts']
  : isIntegration
    ? ['test/integration/**/*.test.ts']
    : ['test/unit/**/*.test.ts', 'test/contract/**/*.test.ts'];

export default defineConfig({
  test: {
    include,
    environment: 'node',
    pool: 'threads',
  },
});

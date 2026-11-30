import { defineConfig } from 'vitest/config';

const normalizedArgs = process.argv.slice(2).map((arg) => arg.replace(/\\/g, '/'));
const hasUnit = normalizedArgs.some((arg) => arg.includes('test/unit'));
const hasContract = normalizedArgs.some((arg) => arg.includes('test/contract'));
const hasRuntime = normalizedArgs.some((arg) => arg.includes('test/runtime'));
const hasIntegration = normalizedArgs.some((arg) => arg.includes('test/integration'));

const matchedSuites: string[] = [];
if (hasUnit) {
  matchedSuites.push('test/unit/**/*.test.ts');
}
if (hasContract) {
  matchedSuites.push('test/contract/**/*.test.ts');
}
if (hasRuntime) {
  matchedSuites.push('test/runtime/**/*.test.ts');
}
if (hasIntegration) {
  matchedSuites.push('test/integration/**/*.test.ts');
}

const include =
  matchedSuites.length > 0
    ? matchedSuites
    : ['test/unit/**/*.test.ts', 'test/contract/**/*.test.ts'];

export default defineConfig({
  test: {
    include,
    environment: 'node',
    pool: 'threads',
  },
});

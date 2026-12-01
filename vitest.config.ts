import { defineConfig } from 'vitest/config';

const rawArgs = process.argv.slice(2);
const positionalArgs: string[] = [];
const FLAGS_WITH_VALUE = new Set([
  '--exclude',
  '--outputFile',
  '--config',
  '-c',
  '--root',
  '-r',
  '--dir',
  '--reporter',
  '--pool',
  '--environment',
  '--testNamePattern',
  '-t',
]);

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i] ?? '';
  if (arg.startsWith('-')) {
    if (!arg.includes('=') && FLAGS_WITH_VALUE.has(arg)) {
      i++;
    }
    continue;
  }
  positionalArgs.push(arg.replace(/\\/g, '/'));
}

const hasUnit = positionalArgs.some((arg) => /(?:^|\/)test\/unit(?:\/|$)/.test(arg));
const hasContract = positionalArgs.some((arg) => /(?:^|\/)test\/contract(?:\/|$)/.test(arg));
const hasRuntime = positionalArgs.some((arg) => /(?:^|\/)test\/runtime(?:\/|$)/.test(arg));
const hasIntegration = positionalArgs.some((arg) => /(?:^|\/)test\/integration(?:\/|$)/.test(arg));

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

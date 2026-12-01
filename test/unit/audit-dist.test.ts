import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeDtsSource,
  analyzeJsSource,
  auditDist,
  isNodeBuiltinSpecifier,
} from '../../scripts/audit-dist.mjs';

function writeTempDist(files: Record<string, string>, deps?: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kashier-audit-dist-'));
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'test-pkg', version: '0.0.0', ...(deps ? { dependencies: deps } : {}) }),
  );
  const distDir = path.join(dir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });

  const defaults: Record<string, string> = {
    'index.mjs': 'export const ok = 1;\n',
    'index.cjs': 'exports.ok = 1;\n',
    'index.d.mts': 'export declare const ok: number;\n',
    'index.d.cts': 'export declare const ok: number;\n',
    'webhooks.mjs': 'export const verify = () => true;\n',
    'webhooks.cjs': 'exports.verify = () => true;\n',
    'webhooks.d.mts': 'export declare const verify: () => boolean;\n',
    'webhooks.d.cts': 'export declare const verify: () => boolean;\n',
  };

  for (const [name, content] of Object.entries({ ...defaults, ...files })) {
    const target = path.join(distDir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }

  return dir;
}

describe('scripts/audit-dist.mjs AST analyzer and dist verifier', () => {
  it('detects bare and node:-prefixed Node built-ins accurately', () => {
    expect(isNodeBuiltinSpecifier('node:crypto')).toBe(true);
    expect(isNodeBuiltinSpecifier('crypto')).toBe(true);
    expect(isNodeBuiltinSpecifier('fs/promises')).toBe(true);
    expect(isNodeBuiltinSpecifier('node:fs/promises')).toBe(true);
    expect(isNodeBuiltinSpecifier('./webhooks-chunk.mjs')).toBe(false);
    expect(isNodeBuiltinSpecifier('kashier-sdk/webhooks')).toBe(false);
  });

  it('catches process.env across regex-vs-division, optional chaining, templates, and bracket access without false positives', () => {
    const open = '${';
    const falseNegativeProbes = [
      "if (cond) /'/.test(x); const a = process.env.SECRET;",
      "export default /'/.test(x); const a = process.env.SECRET;",
      'const x = a++ / process.env.SECRET;',
      'const x = obj.return / process.env.FOO;',
      'const x = process?.env?.FOO;',
      "const x = process?.['env']?.FOO;",
      'const x = process[`env`];',
      'const x = globalThis.process.env.BAR;',
      `const x = \`hello ${open}process.env.FOO} world\`;`,
      `const x = \`a ${open} { k: \`b ${open}process.env.FOO}\` }.k } c\`;`,
    ];

    for (const code of falseNegativeProbes) {
      const res = analyzeJsSource(code);
      expect(res.forbiddenProcessEnv.length, `Expected process.env detection for: ${code}`).toBe(1);
    }

    // Benign comments & string literals must NOT trigger false positives
    const benign = `
      // process.env.SECRET and require('fs') and import('node:crypto')
      /* process['env'] */
      const msg = "do not call require('fs') or process.env or process['env']";
      const re = /[!'()*]/g;
      const tmpl = \`static text mentioning process.env and node:fs\`;
    `;
    const benignRes = analyzeJsSource(benign);
    expect(benignRes.forbiddenProcessEnv).toEqual([]);
    expect(benignRes.forbiddenNodeSpecifiers).toEqual([]);
    expect(benignRes.specifiers).toEqual([]);
  });

  it('catches static, dynamic, template, and optioned Node built-in imports', () => {
    const badImports = [
      "import crypto from 'crypto';",
      "import { readFile } from 'node:fs/promises';",
      "export { join } from 'path';",
      "const fs = require('fs/promises');",
      'const fs = require(`fs`);',
      'const mod = await import(`node:crypto`);',
      "const mod = await import('fs', { with: { type: 'js' } });",
      `const mod = await import(\`node:${'${'}name}\`);`,
    ];

    for (const code of badImports) {
      const res = analyzeJsSource(code);
      expect(
        res.forbiddenNodeSpecifiers.length,
        `Expected built-in detection for: ${code}`,
      ).toBeGreaterThan(0);
    }
  });

  it('checks .d.{mts,cts} for real AnyKeyword while ignoring comments and string literal types', () => {
    expect(
      analyzeDtsSource("/** accepts any value */\nexport type Mode = 'any' | 'all';\n"),
    ).toEqual({ hasAny: false, anyCount: 0 });
    expect(analyzeDtsSource('export declare const x: any;\n')).toEqual({
      hasAny: true,
      anyCount: 1,
    });
  });

  it('traverses transitive dist/webhooks.{mjs,cjs} chunks and rejects forbidden REST/client markers, unresolved chunks, and runtime deps', () => {
    // 1. Clean bundle passes
    const cleanDir = writeTempDist({
      'webhooks.mjs': 'export { verify } from "./webhooks-shared.mjs";\n',
      'webhooks-shared.mjs':
        '/** JSDoc mentioning /v2/webhooks and HttpClient */\nexport const verify = () => true;\n',
      'webhooks.cjs': 'module.exports = require("./webhooks-shared.cjs");\n',
      'webhooks-shared.cjs': 'exports.verify = () => true;\n',
    });
    try {
      const res = auditDist(cleanDir);
      expect(res.ok).toBe(true);
      expect(res.auditedWebhookFiles).toBe(4);
    } finally {
      fs.rmSync(cleanDir, { recursive: true, force: true });
    }

    // 2. Transitive chunk with bundler-suffixed HttpClient2 or /v2/webhooks string fails
    const leakedDir = writeTempDist({
      'webhooks.mjs': 'export { verify } from "./webhooks-shared.mjs";\n',
      'webhooks-shared.mjs':
        'const client = new HttpClient2(); export const verify = () => "/v2/webhooks";\n',
    });
    try {
      const res = auditDist(leakedDir);
      expect(res.ok).toBe(false);
      expect(res.errors.some((e: string) => e.includes('HttpClient2'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('/v2/webhooks endpoint'))).toBe(true);
    } finally {
      fs.rmSync(leakedDir, { recursive: true, force: true });
    }

    // 3. Unresolved relative chunk in webhooks.cjs fails
    const missingChunkDir = writeTempDist({
      'webhooks.cjs': 'module.exports = require("./missing-chunk.cjs");\n',
    });
    try {
      const res = auditDist(missingChunkDir);
      expect(res.ok).toBe(false);
      expect(res.errors.some((e: string) => e.includes('unresolved relative import'))).toBe(true);
    } finally {
      fs.rmSync(missingChunkDir, { recursive: true, force: true });
    }

    // 4. Non-empty runtime dependencies fail
    const depsDir = writeTempDist({}, { lodash: '4.17.21' });
    try {
      const res = auditDist(depsDir);
      expect(res.ok).toBe(false);
      expect(res.errors).toContain('Runtime dependencies must be empty');
    } finally {
      fs.rmSync(depsDir, { recursive: true, force: true });
    }

    // 5. E05 route/factory markers (/v3/cards/, /v3/orders, createTokensResource, sub-factories, createSessionsResource, createOrdersResource) fail in dist/webhooks.*
    const e05LeakDir = writeTempDist({
      'webhooks.mjs': 'export { verify } from "./webhooks-e05.mjs";\n',
      'webhooks-e05.mjs': `
        const a = createTokensResource();
        const b = createSessionsResource$1();
        const c = createOrdersResource2();
        const d = createCustomerTokenOps();
        const e = createMerchantTokenOps$1();
        const f = createPayWithTokenOp2();
        export const verify = () => ["/v3/cards/customer", "/v3/orders", a, b, c, d, e, f];
      `,
    });
    try {
      const res = auditDist(e05LeakDir);
      expect(res.ok).toBe(false);
      expect(res.errors.some((e: string) => e.includes('/v3/cards/ endpoint'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('/v3/orders endpoint'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('createTokensResource'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('createCustomerTokenOps'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('createMerchantTokenOps$1'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('createPayWithTokenOp2'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('createSessionsResource$1'))).toBe(true);
      expect(res.errors.some((e: string) => e.includes('createOrdersResource2'))).toBe(true);
    } finally {
      fs.rmSync(e05LeakDir, { recursive: true, force: true });
    }

    // 6. E06 route/factory markers (7 path regexes + 3 resource factory names) fail in dist/webhooks.*
    const e06PathProbes: Array<{ sample: string; expectedLabel: string }> = [
      { sample: '/v2/payment-link', expectedLabel: '/v2/payment-link endpoint' },
      { sample: '/v2/customers/C-123', expectedLabel: '/v2/customers endpoint' },
      { sample: '/v2/constants/banks', expectedLabel: '/v2/constants/ endpoint' },
      { sample: '/v2/payment-fees/calculate', expectedLabel: '/v2/payment-fees/ endpoint' },
      { sample: '/v2/discounts', expectedLabel: '/v2/discounts endpoint' },
      { sample: '/v3/payment/exchange-rate', expectedLabel: '/v3/payment/exchange-rate endpoint' },
      { sample: '/merchant/installments/plans', expectedLabel: '/merchant/installments/ endpoint' },
    ];

    for (const { sample, expectedLabel } of e06PathProbes) {
      const leakDir = writeTempDist({
        'webhooks.mjs': 'export { verify } from "./webhooks-e06-path.mjs";\n',
        'webhooks-e06-path.mjs': `export const verify = () => "${sample}";\n`,
      });
      try {
        const res = auditDist(leakDir);
        expect(res.ok, `Expected auditDist to reject ${sample}`).toBe(false);
        expect(
          res.errors.some((e: string) => e.includes(expectedLabel)),
          `Expected error mentioning "${expectedLabel}" for ${sample}`,
        ).toBe(true);
      } finally {
        fs.rmSync(leakDir, { recursive: true, force: true });
      }
    }

    const e06FactoryProbes = [
      'createPaymentLinksResource',
      'createCustomersResource$1',
      'createReferenceResource2',
      'requirePathSegment',
      'requireHttpUrl$1',
      'requireHttpsUrl',
      'requireChargeCurrency',
      'serializeIsoDate2',
      'validateDateRange',
    ];

    for (const factoryName of e06FactoryProbes) {
      const leakDir = writeTempDist({
        'webhooks.cjs': 'module.exports = require("./webhooks-e06-factory.cjs");\n',
        'webhooks-e06-factory.cjs': `const res = ${factoryName}(); exports.verify = () => res;\n`,
      });
      try {
        const res = auditDist(leakDir);
        expect(res.ok, `Expected auditDist to reject ${factoryName}`).toBe(false);
        expect(
          res.errors.some((e: string) => e.includes(factoryName)),
          `Expected error mentioning "${factoryName}"`,
        ).toBe(true);
      } finally {
        fs.rmSync(leakDir, { recursive: true, force: true });
      }
    }
  });
});

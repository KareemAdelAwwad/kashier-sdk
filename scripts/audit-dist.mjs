import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'rolldown/experimental';

export const REQUIRED_DIST_FILES = [
  'index.mjs',
  'index.cjs',
  'index.d.mts',
  'index.d.cts',
  'webhooks.mjs',
  'webhooks.cjs',
  'webhooks.d.mts',
  'webhooks.d.cts',
];

const BUILTIN_SET = new Set(
  builtinModules.flatMap((mod) =>
    mod.startsWith('node:') ? [mod, mod.slice(5)] : [mod, `node:${mod}`],
  ),
);

const WEBHOOKS_FORBIDDEN_STRING_MARKERS = [
  { label: '/v3/payment/ endpoint', regex: /\/v3\/payment\// },
  { label: '/v3/cards/ endpoint', regex: /\/v3\/cards\// },
  { label: '/v3/orders endpoint', regex: /\/v3\/orders\b/ },
  { label: '/v2/aggregator/ endpoint', regex: /\/v2\/aggregator\// },
  { label: '/v2/webhooks endpoint', regex: /\/v2\/webhooks\b/ },
  { label: '/v2/payment-link endpoint', regex: /\/v2\/payment-link\b/ },
  { label: '/v2/customers endpoint', regex: /\/v2\/customers\b/ },
  { label: '/v2/constants/ endpoint', regex: /\/v2\/constants\// },
  { label: '/v2/payment-fees/ endpoint', regex: /\/v2\/payment-fees\// },
  { label: '/v2/discounts endpoint', regex: /\/v2\/discounts\b/ },
  { label: '/v3/payment/exchange-rate endpoint', regex: /\/v3\/payment\/exchange-rate\b/ },
  { label: '/merchant/installments/ endpoint', regex: /\/merchant\/installments\// },
  { label: 'test-api.kashier.io host', regex: /test-api\.kashier\.io/ },
  { label: 'test-fep.kashier.io host', regex: /test-fep\.kashier\.io/ },
  { label: 'api.kashier.io host', regex: /\bapi\.kashier\.io/ },
  { label: 'fep.kashier.io host', regex: /\bfep\.kashier\.io/ },
];

const FORBIDDEN_HTTP_IDENTIFIER_REGEX =
  /^(?:HttpClient|createSessionsResource|createOrdersResource|createTokensResource|createCustomerTokenOps|createMerchantTokenOps|createPayWithTokenOp|createWebhooksResource|createPaymentLinksResource|createCustomersResource|createReferenceResource|requirePathSegment|requireHttpUrl|requireHttpsUrl|requireChargeCurrency|serializeIsoDate|validateDateRange)[\w$]*$/;
const KASHIER_CLASS_IDENTIFIER_REGEX = /^Kashier(?:\$\d+|\d+)?$/;
const GLOBAL_OBJECT_NAMES = new Set(['globalThis', 'global', 'window', 'self']);

export function isNodeBuiltinSpecifier(specifier) {
  if (specifier.startsWith('node:')) {
    return true;
  }
  if (BUILTIN_SET.has(specifier)) {
    return true;
  }
  const slashIndex = specifier.indexOf('/');
  if (slashIndex !== -1 && BUILTIN_SET.has(specifier.slice(0, slashIndex))) {
    return true;
  }
  return false;
}

function getStaticStringValue(node) {
  if (!node || typeof node !== 'object') {
    return undefined;
  }
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  if (
    node.type === 'TemplateLiteral' &&
    Array.isArray(node.expressions) &&
    node.expressions.length === 0 &&
    Array.isArray(node.quasis) &&
    node.quasis.length === 1
  ) {
    return node.quasis[0]?.value?.cooked ?? node.quasis[0]?.value?.raw;
  }
  return undefined;
}

function isProcessExpression(node) {
  let current = node;
  while (
    current &&
    (current.type === 'ParenthesizedExpression' || current.type === 'ChainExpression')
  ) {
    current = current.expression;
  }
  if (!current || typeof current !== 'object') {
    return false;
  }
  if (current.type === 'Identifier' && current.name === 'process') {
    return true;
  }
  if (
    current.type === 'MemberExpression' &&
    !current.computed &&
    current.property?.type === 'Identifier' &&
    current.property.name === 'process' &&
    current.object?.type === 'Identifier' &&
    GLOBAL_OBJECT_NAMES.has(current.object.name)
  ) {
    return true;
  }
  return false;
}

function walkAst(node, visitor) {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      walkAst(item, visitor);
    }
    return;
  }
  if (typeof node.type === 'string') {
    visitor(node);
  }
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') {
      continue;
    }
    const child = node[key];
    if (child && typeof child === 'object') {
      walkAst(child, visitor);
    }
  }
}

/**
 * Inspects a compiled JS/MJS/CJS file using Rolldown's OXC ESTree AST parser,
 * avoiding hand-rolled regex-vs-division and string/template lexing edge cases.
 */
export function analyzeJsSource(source, filePath = 'chunk.mjs') {
  const parsed = parseSync(filePath, source);
  const specifiers = [];
  const forbiddenNodeSpecifiers = [];
  const forbiddenProcessEnv = [];
  const webhooksForbiddenMatches = [];

  function recordSpecifier(spec) {
    specifiers.push(spec);
    if (isNodeBuiltinSpecifier(spec)) {
      forbiddenNodeSpecifiers.push(spec);
    }
  }

  function checkForbiddenStringText(text) {
    for (const { label, regex } of WEBHOOKS_FORBIDDEN_STRING_MARKERS) {
      if (regex.test(text)) {
        webhooksForbiddenMatches.push(label);
      }
    }
  }

  walkAst(parsed.program, (node) => {
    // 1. Static import/export declarations
    if (
      (node.type === 'ImportDeclaration' ||
        node.type === 'ExportNamedDeclaration' ||
        node.type === 'ExportAllDeclaration') &&
      node.source
    ) {
      const spec = getStaticStringValue(node.source);
      if (spec !== undefined) {
        recordSpecifier(spec);
      }
    }

    // 2. Dynamic import(...)
    if (node.type === 'ImportExpression' && node.source) {
      const spec = getStaticStringValue(node.source);
      if (spec !== undefined) {
        recordSpecifier(spec);
      } else if (
        node.source.type === 'TemplateLiteral' &&
        Array.isArray(node.source.quasis) &&
        node.source.quasis[0]
      ) {
        const head = node.source.quasis[0].value?.cooked ?? node.source.quasis[0].value?.raw ?? '';
        if (head.startsWith('node:')) {
          forbiddenNodeSpecifiers.push(head);
        }
      }
    }

    // 3. CJS require(...)
    if (
      node.type === 'CallExpression' &&
      node.callee?.type === 'Identifier' &&
      node.callee.name === 'require' &&
      Array.isArray(node.arguments) &&
      node.arguments.length > 0
    ) {
      const arg0 = node.arguments[0];
      const spec = getStaticStringValue(arg0);
      if (spec !== undefined) {
        recordSpecifier(spec);
      } else if (arg0?.type === 'TemplateLiteral' && Array.isArray(arg0.quasis) && arg0.quasis[0]) {
        const head = arg0.quasis[0].value?.cooked ?? arg0.quasis[0].value?.raw ?? '';
        if (head.startsWith('node:')) {
          forbiddenNodeSpecifiers.push(head);
        }
      }
    }

    // 4. Runtime process.env / process?.env / process['env'] / process[`env`]
    if (node.type === 'MemberExpression' && isProcessExpression(node.object)) {
      if (!node.computed && node.property?.type === 'Identifier' && node.property.name === 'env') {
        forbiddenProcessEnv.push(source.slice(node.start, node.end));
      } else if (node.computed && getStaticStringValue(node.property) === 'env') {
        forbiddenProcessEnv.push(source.slice(node.start, node.end));
      }
    }

    // 5. Webhooks subpath isolation markers (AST nodes only — comments are ignored)
    if (node.type === 'Identifier' && FORBIDDEN_HTTP_IDENTIFIER_REGEX.test(node.name)) {
      webhooksForbiddenMatches.push(node.name);
    }
    if (
      (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') &&
      node.id?.type === 'Identifier' &&
      KASHIER_CLASS_IDENTIFIER_REGEX.test(node.id.name)
    ) {
      webhooksForbiddenMatches.push('Kashier client class');
    }
    if (
      node.type === 'VariableDeclarator' &&
      node.id?.type === 'Identifier' &&
      KASHIER_CLASS_IDENTIFIER_REGEX.test(node.id.name) &&
      node.init?.type === 'ClassExpression'
    ) {
      webhooksForbiddenMatches.push('Kashier client class');
    }
    if (node.type === 'Literal' && typeof node.value === 'string') {
      checkForbiddenStringText(node.value);
    }
    if (node.type === 'TemplateElement') {
      const text = node.value?.cooked ?? node.value?.raw ?? '';
      checkForbiddenStringText(text);
    }
  });

  return {
    specifiers,
    forbiddenNodeSpecifiers: [...new Set(forbiddenNodeSpecifiers)],
    forbiddenProcessEnv: [...new Set(forbiddenProcessEnv)],
    webhooksForbiddenMatches: [...new Set(webhooksForbiddenMatches)],
  };
}

/**
 * Inspects a TypeScript declaration file (.d.mts / .d.cts) for any exported `any` keyword.
 */
export function analyzeDtsSource(source, filePath = 'index.d.mts') {
  const parsed = parseSync(filePath, source);
  let anyCount = 0;

  walkAst(parsed.program, (node) => {
    if (node.type === 'TSAnyKeyword') {
      anyCount++;
    }
  });

  return { hasAny: anyCount > 0, anyCount };
}

function resolveRelativeChunk(fromFile, specifier) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  if (fs.existsSync(base) && fs.statSync(base).isFile()) {
    return base;
  }
  for (const ext of ['.mjs', '.cjs', '.js']) {
    const candidate = `${base}${ext}`;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return undefined;
}

export function auditWebhooksTransitiveIsolation(entryFiles, rootDir = process.cwd()) {
  const visited = new Set();
  const errors = [];
  const queue = entryFiles.map((file) => path.resolve(rootDir, file));

  while (queue.length > 0) {
    const currentFile = queue.shift();
    if (!currentFile || visited.has(currentFile)) {
      continue;
    }
    visited.add(currentFile);

    const contents = fs.readFileSync(currentFile, 'utf8');
    const analysis = analyzeJsSource(contents, currentFile);
    const relPath = path.relative(rootDir, currentFile);

    for (const label of analysis.webhooksForbiddenMatches) {
      errors.push(
        `Subpath isolation failure: dist/webhooks transitive chunk ${relPath} references forbidden ${label}`,
      );
    }

    for (const specifier of analysis.specifiers) {
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
        continue;
      }
      const resolved = resolveRelativeChunk(currentFile, specifier);
      if (resolved === undefined) {
        errors.push(
          `Subpath isolation failure: unresolved relative import "${specifier}" in ${relPath}`,
        );
        continue;
      }
      if (!visited.has(resolved)) {
        queue.push(resolved);
      }
    }
  }

  return { auditedWebhookFiles: visited.size, errors };
}

export function auditDist(rootDir = process.cwd()) {
  const errors = [];
  const distDir = path.join(rootDir, 'dist');

  for (const file of REQUIRED_DIST_FILES) {
    if (!fs.existsSync(path.join(distDir, file))) {
      errors.push(`Missing dist/${file}`);
    }
  }

  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
    errors.push('Runtime dependencies must be empty');
  }

  function walk(dir) {
    if (!fs.existsSync(dir)) {
      return;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }

      const relPath = path.relative(rootDir, fullPath);
      const contents = fs.readFileSync(fullPath, 'utf8');

      if (/\.(mjs|cjs)$/.test(entry.name)) {
        const analysis = analyzeJsSource(contents, fullPath);
        for (const specifier of analysis.forbiddenNodeSpecifiers) {
          errors.push(`Forbidden Node built-in import "${specifier}" in ${relPath}`);
        }
        for (const expr of analysis.forbiddenProcessEnv) {
          errors.push(`Forbidden process.env access (${expr}) in ${relPath}`);
        }
      }

      if (/\.d\.(mts|cts)$/.test(entry.name)) {
        const dts = analyzeDtsSource(contents, fullPath);
        if (dts.hasAny) {
          errors.push(`Forbidden any type in ${relPath}`);
        }
      }
    }
  }

  walk(distDir);

  let auditedWebhookFiles = 0;
  if (
    fs.existsSync(path.join(distDir, 'webhooks.mjs')) &&
    fs.existsSync(path.join(distDir, 'webhooks.cjs'))
  ) {
    const isolation = auditWebhooksTransitiveIsolation(
      ['dist/webhooks.mjs', 'dist/webhooks.cjs'],
      rootDir,
    );
    auditedWebhookFiles = isolation.auditedWebhookFiles;
    errors.push(...isolation.errors);
  }

  return {
    ok: errors.length === 0,
    errors,
    auditedWebhookFiles,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const result = auditDist(process.cwd());
  if (!result.ok) {
    for (const err of result.errors) {
      console.error(err);
    }
    process.exit(1);
  }
  console.log(
    `dist audit passed: 8 entry artifacts present, 0 node built-ins, 0 process.env, 0 exported any, 0 runtime deps, webhooks isolated (${result.auditedWebhookFiles} transitive files checked)`,
  );
}

import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

const requiredFiles = [
  'index.mjs',
  'index.cjs',
  'index.d.mts',
  'index.d.cts',
  'webhooks.mjs',
  'webhooks.cjs',
  'webhooks.d.mts',
  'webhooks.d.cts',
];

for (const file of requiredFiles) {
  if (!fs.existsSync(path.join('dist', file))) {
    console.error(`Missing dist/${file}`);
    process.exit(1);
  }
}

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  console.error('Runtime dependencies must be empty');
  process.exit(1);
}

const BUILTIN_SET = new Set(
  builtinModules.flatMap((mod) =>
    mod.startsWith('node:') ? [mod, mod.slice(5)] : [mod, `node:${mod}`],
  ),
);

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'delete',
  'void',
  'typeof',
  'in',
  'instanceof',
  'new',
  'yield',
  'await',
  'of',
  'else',
  'do',
]);

/**
 * Strips JS comments (and optionally replaces static string/template chunks with empty
 * literals while preserving recursively sanitized `${...}` interpolations) and respects
 * string literals, nested template expressions, and regex literals (e.g. `/[!'()*]/g`).
 */
function sanitizeJsSlice(source, startIndex, stripStrings, stopAtClosingBrace) {
  let out = '';
  let i = startIndex;
  const len = source.length;
  let canStartRegex = true;
  let braceDepth = 0;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (stopAtClosingBrace) {
      if (ch === '{') {
        braceDepth++;
        out += ch;
        canStartRegex = true;
        i++;
        continue;
      }
      if (ch === '}') {
        if (braceDepth === 0) {
          return { out, nextIndex: i + 1 };
        }
        braceDepth--;
        out += ch;
        canStartRegex = true;
        i++;
        continue;
      }
    }

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') {
        i++;
      }
      out += ' ';
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        i++;
      }
      i += 2;
      out += ' ';
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex) {
      let j = i + 1;
      let inClass = false;
      while (j < len) {
        const c = source[j];
        if (c === '\\') {
          j += 2;
          continue;
        }
        if (c === '[') {
          inClass = true;
        } else if (c === ']') {
          inClass = false;
        } else if (c === '/' && !inClass) {
          j++;
          while (j < len && /[a-z]/i.test(source[j])) {
            j++;
          }
          break;
        } else if (c === '\n') {
          break;
        }
        j++;
      }
      out += stripStrings ? '/_/' : source.slice(i, j);
      i = j;
      canStartRegex = false;
      continue;
    }

    // Single or double quoted string
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < len && source[j] !== quote) {
        if (source[j] === '\\') {
          j += 2;
          continue;
        }
        j++;
      }
      j = Math.min(j + 1, len);
      out += stripStrings ? '""' : source.slice(i, j);
      i = j;
      canStartRegex = false;
      continue;
    }

    // Template literal: recursively sanitize `${...}` expressions while optionally stripping static chunks
    if (ch === '`') {
      out += '`';
      let j = i + 1;
      while (j < len) {
        const c = source[j];
        if (c === '\\') {
          if (!stripStrings) {
            out += source.slice(j, Math.min(j + 2, len));
          }
          j += 2;
          continue;
        }
        if (c === '`') {
          out += '`';
          j++;
          break;
        }
        if (c === '$' && source[j + 1] === '{') {
          out += '${';
          const expr = sanitizeJsSlice(source, j + 2, stripStrings, true);
          out += expr.out;
          out += '}';
          j = expr.nextIndex;
          continue;
        }
        if (!stripStrings) {
          out += c;
        }
        j++;
      }
      i = j;
      canStartRegex = false;
      continue;
    }

    // Identifier / keyword
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[\w$]/.test(source[j])) {
        j++;
      }
      const word = source.slice(i, j);
      out += word;
      i = j;
      canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
      continue;
    }

    // Number
    if (/\d/.test(ch)) {
      let j = i + 1;
      while (j < len && /[\w.]/.test(source[j])) {
        j++;
      }
      out += source.slice(i, j);
      i = j;
      canStartRegex = false;
      continue;
    }

    // Whitespace preserves canStartRegex
    if (/\s/.test(ch)) {
      out += ch;
      i++;
      continue;
    }

    // Punctuation
    out += ch;
    canStartRegex = ch !== ')' && ch !== ']';
    i++;
  }

  return { out, nextIndex: i };
}

function sanitizeJs(source, stripStrings = false) {
  return sanitizeJsSlice(source, 0, stripStrings, false).out;
}

const SPECIFIER_PATTERNS = [
  /(?:^|[;{}])\s*(?:import|export)(?:\s+type)?(?:\s*\*\s*(?:as\s+[\w$]+\s*)?|\s*\{[^}]*\}|\s+[\w$]+(?:\s*,\s*(?:\*\s*as\s+[\w$]+|\{[^}]*\}))?)\s*from\s*['"]([^'"]+)['"]/gm,
  /(?:^|[;{}])\s*import\s*['"]([^'"]+)['"]/gm,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

function extractModuleSpecifiers(commentStrippedSource) {
  const specifiers = [];
  for (const pattern of SPECIFIER_PATTERNS) {
    pattern.lastIndex = 0;
    let match = pattern.exec(commentStrippedSource);
    while (match !== null) {
      if (match[1]) {
        specifiers.push(match[1]);
      }
      match = pattern.exec(commentStrippedSource);
    }
  }
  return specifiers;
}

function isNodeBuiltinSpecifier(specifier) {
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

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }

    const contents = fs.readFileSync(fullPath, 'utf8');

    if (/\.(mjs|cjs)$/.test(entry.name)) {
      const noComments = sanitizeJs(contents, false);
      const noCommentsOrStrings = sanitizeJs(contents, true);

      if (/['"]node:[a-z]/.test(noComments)) {
        console.error(`Forbidden node: import in ${fullPath}`);
        process.exit(1);
      }

      for (const specifier of extractModuleSpecifiers(noComments)) {
        if (isNodeBuiltinSpecifier(specifier)) {
          console.error(`Forbidden Node built-in import "${specifier}" in ${fullPath}`);
          process.exit(1);
        }
      }

      if (
        /\bprocess\s*\.\s*env\b/.test(noCommentsOrStrings) ||
        /\bprocess\s*\[\s*['"]env['"]\s*\]/.test(noComments)
      ) {
        console.error(`Forbidden process.env access in ${fullPath}`);
        process.exit(1);
      }
    }

    if (/\.d\.(mts|cts)$/.test(entry.name)) {
      const stripped = sanitizeJs(contents, false);
      if (/\bany\b/.test(stripped)) {
        console.error(`Forbidden any type in ${fullPath}`);
        process.exit(1);
      }
    }
  }
}

walk('dist');

const WEBHOOKS_FORBIDDEN_MARKERS = [
  { label: 'HttpClient', regex: /\bHttpClient\b/ },
  {
    label: 'Kashier client class',
    regex: /\b(?:class\s+Kashier|(?:var|let|const)\s+Kashier\s*=\s*class)\b/,
  },
  { label: '/v3/payment/ endpoint', regex: /\/v3\/payment\// },
  { label: '/v3/orders/ endpoint', regex: /\/v3\/orders\// },
  { label: '/v2/aggregator/ endpoint', regex: /\/v2\/aggregator\// },
  { label: '/v2/webhooks endpoint', regex: /\/v2\/webhooks\b/ },
  { label: 'test-api.kashier.io host', regex: /test-api\.kashier\.io/ },
  { label: 'test-fep.kashier.io host', regex: /test-fep\.kashier\.io/ },
  { label: 'api.kashier.io host', regex: /\bapi\.kashier\.io/ },
  { label: 'fep.kashier.io host', regex: /\bfep\.kashier\.io/ },
];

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

function auditWebhooksTransitiveIsolation(entryFiles) {
  const visited = new Set();
  const queue = entryFiles.map((file) => path.resolve(file));

  while (queue.length > 0) {
    const currentFile = queue.shift();
    if (!currentFile || visited.has(currentFile)) {
      continue;
    }
    visited.add(currentFile);

    const contents = fs.readFileSync(currentFile, 'utf8');
    const noComments = sanitizeJs(contents, false);

    for (const { label, regex } of WEBHOOKS_FORBIDDEN_MARKERS) {
      if (regex.test(noComments)) {
        console.error(
          `Subpath isolation failure: dist/webhooks transitive chunk ${path.relative(process.cwd(), currentFile)} references forbidden ${label}`,
        );
        process.exit(1);
      }
    }

    for (const specifier of extractModuleSpecifiers(noComments)) {
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
        continue;
      }
      const resolved = resolveRelativeChunk(currentFile, specifier);
      if (resolved === undefined) {
        console.error(
          `Subpath isolation failure: unresolved relative import "${specifier}" in ${path.relative(process.cwd(), currentFile)}`,
        );
        process.exit(1);
      }
      if (!visited.has(resolved)) {
        queue.push(resolved);
      }
    }
  }

  return visited.size;
}

const auditedWebhookFiles = auditWebhooksTransitiveIsolation([
  'dist/webhooks.mjs',
  'dist/webhooks.cjs',
]);

console.log(
  `dist audit passed: 8 entry artifacts present, 0 node built-ins, 0 process.env, 0 exported any, 0 runtime deps, webhooks isolated (${auditedWebhookFiles} transitive files checked)`,
);

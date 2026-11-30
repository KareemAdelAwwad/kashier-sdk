import fs from 'node:fs';
import path from 'node:path';

const requiredFiles = ['index.mjs', 'index.cjs', 'index.d.mts', 'index.d.cts'];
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

const COMMENT_OR_STRING_REGEX = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g;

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

    if (/\.(mjs|cjs)$/.test(entry.name) && /['"]node:[a-z]/.test(contents)) {
      console.error(`Forbidden node: import in ${fullPath}`);
      process.exit(1);
    }

    if (/\.d\.(mts|cts)$/.test(entry.name)) {
      const stripped = contents.replace(COMMENT_OR_STRING_REGEX, (match) =>
        match[0] === '/' ? ' ' : match,
      );
      if (/\bany\b/.test(stripped)) {
        console.error(`Forbidden any type in ${fullPath}`);
        process.exit(1);
      }
    }
  }
}

walk('dist');
console.log('dist audit passed: 0 node:* imports, 0 exported any, 0 runtime deps');

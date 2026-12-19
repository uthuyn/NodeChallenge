#!/usr/bin/env node
// Checks every relative Markdown link (file and #anchor) under the given folders. Exit 1 on a broken link.
// Usage: node scripts/check-doc-links.mjs docs README.md
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, extname } from 'node:path';

const roots = process.argv.slice(2).length ? process.argv.slice(2) : ['docs'];
const files = [];
const walk = (p) => {
  if (!existsSync(p)) return;
  if (statSync(p).isDirectory()) {
    for (const e of readdirSync(p)) if (e !== 'node_modules' && !e.startsWith('.')) walk(join(p, e));
  } else if (extname(p) === '.md') files.push(resolve(p));
};
roots.forEach(walk);

// GitHub-style heading slugs.
const slug = (h) =>
  h.trim().toLowerCase().replace(/<[^>]+>/g, '').replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
const anchorCache = new Map();
const anchors = (file) => {
  if (!anchorCache.has(file)) {
    const seen = new Map(); const set = new Set();
    let inCode = false;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (/^\s*```/.test(line)) inCode = !inCode;
      const m = !inCode && /^#{1,6}\s+(.*)$/.exec(line);
      if (!m) continue;
      const base = slug(m[1]); const n = seen.get(base) ?? 0;
      seen.set(base, n + 1); set.add(n ? `${base}-${n}` : base);
    }
    anchorCache.set(file, set);
  }
  return anchorCache.get(file);
};

let broken = 0;
for (const file of files) {
  let inCode = false;
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    if (/^\s*```/.test(line)) { inCode = !inCode; return; }
    if (inCode) return;
    for (const [, target] of line.replace(/`[^`]*`/g, '').matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      if (/^(https?:|mailto:)/.test(target)) continue;
      const [path, hash] = target.split('#');
      const dest = path ? resolve(dirname(file), decodeURIComponent(path)) : file;
      let problem = '';
      if (!existsSync(dest)) problem = 'missing file';
      else if (hash && extname(dest) === '.md' && !anchors(dest).has(hash)) problem = `missing anchor #${hash}`;
      if (problem) { broken++; console.log(`${file}:${i + 1}: ${target} (${problem})`); }
    }
  });
}
console.log(`checked ${files.length} files, broken links: ${broken}`);
process.exit(broken ? 1 : 0);

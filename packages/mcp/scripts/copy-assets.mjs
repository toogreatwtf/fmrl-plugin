import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
const source = new URL('../src/vendor/', import.meta.url);
const target = new URL('../dist/vendor/', import.meta.url);
mkdirSync(target, { recursive: true });
// Notes for refreshing the assets, not part of the package.
const skip = new Set(['README.md', 'upstream.json']);
for (const name of readdirSync(source).filter(n => !skip.has(n))) copyFileSync(new URL(name, source), new URL(name, target));

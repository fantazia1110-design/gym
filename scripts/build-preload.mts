import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const outfile = path.join(root, 'dist/main/preload.cjs');
fs.mkdirSync(path.dirname(outfile), { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/preload/index.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: false,
  minify: false,
  legalComments: 'none',
});

// Sandboxed preloads cannot load arbitrary node_modules at runtime; assert `electron` is the only external require.
const code = fs.readFileSync(outfile, 'utf8');
const externals = [...code.matchAll(/\brequire\(["']([^"']+)["']\)/g)].map((m) => m[1]);
const forbidden = [...new Set(externals.filter((name) => name !== 'electron'))];
if (forbidden.length > 0) {
  throw new Error(`Sandboxed preload bundle has forbidden external require(s): ${forbidden.join(', ')}`);
}
process.stdout.write(`Preload bundled: ${path.relative(root, outfile)} (${code.length} bytes, external requires: electron only)\n`);

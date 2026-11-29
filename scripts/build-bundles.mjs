import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const targets = [
  { entry: 'src/mcp/stdio-control.ts', out: 'plugin/agileforge/server/agileforge-mcp.mjs' },
  { entry: 'src/mcp/stdio-vista.ts', out: 'plugin/agileforge-vista/server/agileforge-vista-mcp.mjs' },
];

for (const t of targets) {
  const outPath = path.join(root, t.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await build({
    entryPoints: [path.join(root, t.entry)],
    outfile: outPath,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify: true,
    banner: {
      js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
    },
    external: ['node:*'],
  });
  const kb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(`${t.out}  ${kb} KB`);
}

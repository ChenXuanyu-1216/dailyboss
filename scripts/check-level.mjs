// npm run check-level [-- <file.json> ...]
// Runs the game's real level checker on each file (default: every content/levels/*.json) and
// prints what it finds. Exits 1 if any file fails. The checker is TypeScript, so it is loaded
// through Vite's SSR module loader rather than compiled separately.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function defaultFiles() {
  const dir = path.join(root, 'content', 'levels');
  const names = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
  return names.map((n) => path.join(dir, n));
}

const args = process.argv.slice(2);
const files = args.length > 0 ? args : await defaultFiles();

const server = await createServer({
  root,
  configFile: path.join(root, 'vite.config.ts'),
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
});

let failed = false;
try {
  const { checkLevelSource } = await server.ssrLoadModule('/src/app/checkLevel.ts');
  for (const file of files) {
    console.log(`== ${file}`);
    let text;
    try {
      text = await readFile(file, 'utf8');
    } catch (err) {
      console.log(`${file}：无法读取文件（${err.code ?? err.message}）`);
      failed = true;
      continue;
    }
    const report = checkLevelSource(text.replace(/^﻿/, ''), path.basename(file));
    for (const line of report.lines) console.log(line);
    if (!report.ok) failed = true;
  }
} finally {
  await server.close();
}
process.exitCode = failed ? 1 : 0;

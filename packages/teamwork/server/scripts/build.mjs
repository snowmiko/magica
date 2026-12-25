import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../node_modules/esbuild/bin/esbuild', import.meta.url))
const result = spawnSync(process.execPath, [
  cli,
  'src/index.ts',
  '--bundle',
  '--format=esm',
  '--platform=node',
  '--target=node22',
  '--minify',
  '--legal-comments=none',
  '--outfile=lib/index.js',
  '--external:@deepseek-ai/*',
  '--external:@meiyukichan/*',
  '--external:fastify',
], { stdio: 'inherit' })
process.exit(result.status ?? 1)

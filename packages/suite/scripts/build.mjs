import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const lib = new URL('../lib/', import.meta.url)
const cli = fileURLToPath(new URL('../node_modules/esbuild/bin/esbuild', import.meta.url))

if (existsSync(lib)) rmSync(lib, { recursive: true, force: true })
mkdirSync(lib, { recursive: true })

const result = spawnSync(process.execPath, [
  cli, 'src/index.ts', '--bundle', '--format=esm', '--platform=node', '--target=node22',
  '--minify', '--legal-comments=none', '--outfile=lib/index.js',
  '--external:@deepseek-ai/*', '--external:@meiyukichan/*',
], { stdio: 'inherit', cwd: root })
if (result.error !== undefined) throw result.error
if (result.status !== 0) throw new Error(`[build] host exited with ${String(result.status)}`)

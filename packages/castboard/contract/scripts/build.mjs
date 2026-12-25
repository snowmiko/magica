import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const cli = fileURLToPath(new URL('../node_modules/esbuild/bin/esbuild', import.meta.url))
rmSync(new URL('../lib', import.meta.url), { recursive: true, force: true })
for (const entry of ['index', 'wire', 'interaction-protocol']) {
  const result = spawnSync(process.execPath, [
    cli,
    `src/${entry}.ts`,
    '--bundle',
    '--format=esm',
    '--platform=node',
    '--target=node22',
    `--outfile=lib/${entry}.js`,
    '--external:@deepseek-ai/*',
  ], { stdio: 'inherit', cwd: root })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const lib = new URL('../lib/', import.meta.url)
const cli = fileURLToPath(new URL('../node_modules/esbuild/bin/esbuild', import.meta.url))

const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

const PKG = '@meiyukichan/dsh-magica-castboard-client'
const CLIENT_BANNER = [
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(PKG)}, factory: (require) => {`,
  'var module = { exports: {} }; var exports = module.exports;',
].join('\n')
const CLIENT_FOOTER = 'return module.exports; } });'

function run(label, args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: root })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(`[build] ${label} exited with ${String(result.status)}`)
}

function buildHost() {
  run('host', [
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
  ])
}

function buildClient() {
  run('client', [
    cli,
    'src/client/index.ts',
    '--bundle',
    '--format=cjs',
    '--platform=browser',
    '--target=chrome120',
    '--minify',
    '--legal-comments=none',
    '--jsx=automatic',
    '--loader:.tsx=tsx',
    '--outfile=lib/client.js',
    ...CLIENT_EXTERNALS.map(specifier => `--external:${specifier}`),
    `--banner:js=${CLIENT_BANNER}`,
    `--footer:js=${CLIENT_FOOTER}`,
    '--log-level=warning',
  ])
}

if (existsSync(lib)) rmSync(lib, { recursive: true, force: true })
mkdirSync(lib, { recursive: true })
buildHost()
buildClient()

if (!readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8').startsWith('window.__ModuleLoader__.load(')) {
  throw new Error('[build] client.js missing loader banner')
}
for (const name of ['index.js', 'client.js']) {
  console.log(`[build] lib/${name} ${(statSync(new URL(`../lib/${name}`, import.meta.url)).size / 1024).toFixed(1)} KiB`)
}

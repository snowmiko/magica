import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const PKG = '@meiyukichan/dsh-magica-teamwork-client'
const root = fileURLToPath(new URL('..', import.meta.url))
const lib = fileURLToPath(new URL('../lib', import.meta.url))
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

const banner = `window.__ModuleLoader__.load({ id: ${JSON.stringify(PKG)}, factory: (require) => {\nvar module = { exports: {} }; var exports = module.exports;`
const footer = 'return module.exports; } });'

function run(args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: root })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

if (existsSync(lib)) rmSync(lib, { recursive: true, force: true })
mkdirSync(lib, { recursive: true })

run([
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

run([
  cli,
  'src/client/index.tsx',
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
  `--banner:js=${banner}`,
  `--footer:js=${footer}`,
])

const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url))
run([tsc, '-p', 'tsconfig.dts.json'])

if (!existsSync(`${lib}/index.js`) || !existsSync(`${lib}/client.js`)) {
  throw new Error('teamwork-client build did not produce lib/index.js and lib/client.js')
}
const client = readFileSync(`${lib}/client.js`, 'utf8')
if (!client.startsWith('window.__ModuleLoader__.load(')) throw new Error('teamwork-client client bundle is missing its closure factory')
const extra = readdirSync(lib).filter(name => !['index.js', 'client.js', 'types'].includes(name))
if (extra.length > 0) throw new Error(`unexpected lib entries: ${extra.join(', ')}`)
console.log(`[build] lib/index.js  ${(statSync(`${lib}/index.js`).size / 1024).toFixed(1)} KiB`)
console.log(`[build] lib/client.js ${(statSync(`${lib}/client.js`).size / 1024).toFixed(1)} KiB`)

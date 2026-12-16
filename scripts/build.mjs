/**
 * Builds the extension for one or both browsers into dist/<target>.
 *
 *   node scripts/build.mjs [chromium|gecko]
 *
 * The background worker is bundled with esbuild into one small file, the UI
 * pages with Vite. Nothing UI-related ever ends up in the worker.
 */
import preact from '@preact/preset-vite'
import { build as esbuild } from 'esbuild'
import { mkdir, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { execSync } from 'node:child_process'
import { build as vite, createLogger } from 'vite'
import { icon } from './icons.mjs'
import { sourceHash } from './source-hash.mjs'
import { manifest } from './manifest.mjs'
import { DEFAULT_KEYWORD, isKeyword } from './keyword.mjs'

/** What this build was made from, so `make status` can tell if the installed copy is behind the source */
function stamp() {
  const git = cmd => {
    try {
      return execSync(`git ${cmd}`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    } catch {
      return ''
    }
  }
  return { commit: git('rev-parse HEAD'), dirty: git('status --porcelain -- src scripts bridge skills package.json').length > 0, source: sourceHash(root), builtAt: new Date().toISOString() }
}

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const targets = args.filter(a => !a.startsWith('--'))
// --out=<dir>: build one target somewhere else than dist/<target> (used to install a copy for daily use)
const outArg = args.find(a => a.startsWith('--out='))?.slice(6)
// --full (or GAMBIARRA_FULL=1): also declare debugger and proxy, which can't be optional permissions
// --test: end-to-end build with host access to 127.0.0.1 (see manifest.mjs). Not for installing.
const test = args.includes('--test')
const full = args.includes('--full') || process.env.GAMBIARRA_FULL === '1'
// --keyword=<k>: the address bar keyword (the installed copy passes the one `make keyword` chose; otherwise `g`)
const keywordArg = args.find(a => a.startsWith('--keyword='))?.slice(10)
const keyword = isKeyword(keywordArg) ? keywordArg : DEFAULT_KEYWORD

for (const target of targets.length ? targets : ['chromium', 'gecko']) {
  const out = outArg ? resolve(outArg) : resolve(root, 'dist', target)
  await rm(out, { recursive: true, force: true })

  await vite({
    root: resolve(root, 'src/ui'),
    base: './',
    logLevel: 'warn',
    // theme-boot.js is a classic script on purpose (it must block, before the first paint) and is built separately below
    customLogger: { ...createLogger('warn'), warn: (m, o) => (m.includes('theme-boot.js') ? undefined : console.warn(m)) },
    plugins: [preact()],
    build: {
      outDir: out,
      emptyOutDir: true,
      target: 'es2022',
      minify: true,
      modulePreload: false,
      rollupOptions: { input: [resolve(root, 'src/ui/options.html'), resolve(root, 'src/ui/popup.html'), resolve(root, 'src/ui/ask.html'), resolve(root, 'src/ui/command.html')] },
    },
  })

  await esbuild({
    entryPoints: [resolve(root, 'src/background.ts')],
    outfile: resolve(out, 'background.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome120',
    legalComments: 'none',
    define: { __TARGET__: JSON.stringify(target), __TEST__: JSON.stringify(test), __FULL__: JSON.stringify(full) },
    pure: ['console.debug'],
  })

  if (!full) {
    const worker = await readFile(resolve(out, 'background.js'), 'utf8')
    const forbidden = /Runtime\.evaluate|chrome\.debugger|Page\.captureScreenshot|ext\.(?:eval|cdp|screenshot)\b/
    const match = worker.match(forbidden)
    if (match) throw new Error(`Lean worker contains full-build page driver code: ${match[0]}`)
  }

  // Applies the theme before the first paint: a classic script in <head> of the extension's pages
  await esbuild({
    entryPoints: [resolve(root, 'src/ui/theme-boot.ts')],
    outfile: resolve(out, 'theme-boot.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome120',
    legalComments: 'none',
  })

  // Injected into pages on demand by the content and image tools (never a content script)
  await esbuild({
    entryPoints: [resolve(root, 'src/extract/entry.ts')],
    outfile: resolve(out, 'extract.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome120',
    legalComments: 'none',
  })

  // Registered as a content script only while the compass gestures are on (see src/features/gestures)
  await esbuild({
    entryPoints: [resolve(root, 'src/features/gestures/content.ts')],
    outfile: resolve(out, 'gestures.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome120',
    legalComments: 'none',
  })

  await mkdir(resolve(out, 'icons'), { recursive: true })
  for (const size of [16, 32, 48, 128]) await writeFile(resolve(out, 'icons', `${size}.png`), icon(size))
  await writeFile(resolve(out, 'build-info.json'), JSON.stringify({ ...stamp(), target, full, test }, null, 2))
  await writeFile(resolve(out, 'manifest.json'), JSON.stringify(manifest(target, { full, test, keyword }), null, 2))

  const { size } = await stat(resolve(out, 'background.js'))
  console.log(`${target}${full ? ' (full)' : ''}${test ? ' (test)' : ''}: ${outArg ? out : `dist/${target}`} (background.js ${(size / 1024).toFixed(1)} KB)`)
}

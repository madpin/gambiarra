/** Rebuilds dist/chromium whenever something in src/ or scripts/ changes. Then reload the extension in the browser. */
import { spawn } from 'node:child_process'
import { watch } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const full = process.env.GAMBIARRA_FULL === '1' ? ['--full'] : []
let running = false
let again = false
let timer

function build() {
  if (running) return void (again = true)
  running = true
  const started = Date.now()
  spawn(process.execPath, ['scripts/build.mjs', 'chromium', ...full], { cwd: root, stdio: 'inherit' }).on('exit', code => {
    running = false
    console.log(code === 0 ? `rebuilt in ${Date.now() - started} ms. Reload the extension (chrome://extensions) to pick it up.` : 'build failed')
    if (again) (again = false), build()
  })
}

for (const dir of ['src', 'scripts']) {
  watch(resolve(root, dir), { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(build, 150)
  })
}
console.log('watching src/ and scripts/ …')
build()

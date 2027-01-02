// Run every browser suite concurrently in isolated directories.
// Performance checks run separately so other processes do not affect them.
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { availableParallelism, tmpdir } from 'node:os'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const web = resolve(process.argv[2] || join(root, 'build/ui-check/web'))
const outputRoot = resolve(process.argv[3] || join(dirname(web), 'browser-checks'))
mkdirSync(outputRoot, { recursive: true })

const jobs = [
  { name: 'basic-and-trig', args: ['check-e2e.mjs', web, '--part=basic-and-trig'] },
  { name: 'greek-advanced', args: ['check-e2e.mjs', web, '--part=greek-advanced'] },
  { name: 'main-and-pinned', args: ['check-e2e.mjs', web, '--part=main-and-pinned'] },
  { name: 'scientific', args: ['check-e2e.mjs', web, '--part=scientific'] },
  { name: 'keyboard-layout', args: ['check-e2e.mjs', web, '--part=keyboard-layout'] },
  { name: 'graph-rail', args: ['check-e2e.mjs', web, '--part=graph-rail'] },
  { name: 'greek-basic', args: ['check-e2e.mjs', web, '--part=greek-basic'] },
  { name: 'keyboard-actions', args: ['check-keyboard-actions-e2e.mjs', web] },
  { name: 'math-editor', args: ['check-math-editor-e2e.mjs', web] },
  { name: 'pack-loader', args: ['check-pack-loader-e2e.mjs', web] },
  { name: 'graph3d', args: ['check-graph3d-e2e.mjs', web] },
]

const NL = String.fromCharCode(10)
const children = new Set()
let stopped = false
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopped = true
    for (const child of children) {
      try { process.kill(-child.pid, signal) } catch { child.kill(signal) }
    }
    process.exit(1)
  })
}

const listing = spawnSync(process.execPath, [join(root, 'scripts/check-e2e.mjs'), web, '--list-parts'], { encoding: 'utf8' })
if (listing.status !== 0) {
  process.stderr.write(listing.stdout || '')
  process.stderr.write(listing.stderr || '')
  process.exit(1)
}
process.stdout.write(listing.stdout)
const counts = JSON.parse(listing.stdout.trim().split(NL).at(-1))
const parts = jobs.filter(j => j.args[0] === 'check-e2e.mjs').map(j => j.args[2].slice('--part='.length))
if (JSON.stringify(Object.keys(counts.parts).sort()) !== JSON.stringify([...parts].sort()) ||
    parts.reduce((n, p) => n + counts.parts[p], 0) !== counts.total) {
  console.error('browser partitions do not cover every scenario')
  process.exit(1)
}

function run(job) {
  return new Promise(done => {
    const dir = join(outputRoot, job.name)
    mkdirSync(dir, { recursive: true })
    // Chrome creates Unix sockets under TMPDIR, whose paths have a short limit.
    const temp = mkdtempSync(join(tmpdir(), 'qb-'))
    const logPath = join(dir, 'output.log')
    const log = createWriteStream(logPath)
    const started = Date.now()
    const [script, ...args] = job.args
    const child = spawn(process.execPath, [join(root, 'scripts', script), ...args], {
      cwd: root,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp, QUOTIENT_BROWSER_OUTPUT: dir },
    })
    children.add(child)
    let finished = false
    const finish = (ok, reason) => {
      if (finished) return
      finished = true
      children.delete(child)
      try {
        rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
      } catch (err) {
        if (!['ENOTEMPTY', 'EBUSY', 'EEXIST'].includes(err.code)) throw err
        console.error('could not remove browser check temp directory ' + temp + ': ' + err.message)
      }
      log.end(() => done({ job, ok, reason, dir, logPath, seconds: ((Date.now() - started) / 1000).toFixed(1) }))
    }
    for (const stream of [child.stdout, child.stderr]) {
      let pending = ''
      const out = stream === child.stdout ? process.stdout : process.stderr
      stream.setEncoding('utf8')
      const emit = line => {
        log.write(line + NL)
        out.write('[' + job.name + '] ' + line + NL)
      }
      stream.on('data', chunk => {
        pending += chunk
        const lines = pending.split(NL)
        pending = lines.pop()
        for (const line of lines) emit(line)
      })
      stream.on('end', () => { if (pending) emit(pending) })
    }
    child.on('error', error => {
      log.write(script + ': ' + error.message + NL)
      finish(false, error.message)
    })
    child.on('close', (code, signal) => finish(code === 0, code === 0 ? '' : 'exit code ' + code + (signal ? ', signal ' + signal : '')))
  })
}

const started = Date.now()
const workers = Math.max(1, Math.min(4, availableParallelism()))
let next = 0
const results = []
console.log('browser checks: ' + jobs.length + ' suites, ' + workers + ' concurrent workers')
await Promise.all(Array.from({ length: workers }, async () => {
  while (!stopped && next < jobs.length) {
    const job = jobs[next++]
    results.push(await run(job))
  }
}))

console.log('browser check summary:')
for (const job of jobs) {
  const r = results.find(x => x.job === job)
  console.log('  ' + (r?.ok ? 'PASS ' : 'FAIL ') + job.name + (r ? ' (' + r.seconds + ' s) ' + r.logPath : ' (not run)'))
}
const failed = results.filter(r => !r.ok)
for (const r of failed) {
  console.error('===== FAILED browser check: ' + r.job.name + ' (' + r.reason + ') =====')
  console.error(readFileSync(r.logPath, 'utf8'))
  console.error('===== end of ' + r.job.name + ' =====')
}
console.log('browser checks completed in ' + ((Date.now() - started) / 1000).toFixed(1) + ' s')
process.exit(failed.length === 0 && results.length === jobs.length ? 0 : 1)

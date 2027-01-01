// Shared headless Chrome launcher for browser checks and measurements.
import { spawn } from 'node:child_process'
import { readFileSync, readdirSync, rmSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const STARTUP_TIMEOUT_MS = 40000
const ATTEMPTS = 2
const TRANSIENT_REMOVAL_ERRORS = new Set(['ENOTEMPTY', 'EBUSY', 'EEXIST'])
const active = new Set()
const profiles = new Set()
const browsers = new WeakMap()
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function within(promise, ms) {
  let timer
  try {
    return await Promise.race([promise, new Promise(r => { timer = setTimeout(r, ms) })])
  } finally {
    clearTimeout(timer)
  }
}

function abortable(promise, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    if (signal.aborted) {
      Promise.resolve(promise).catch(() => {})
      reject(signal.reason)
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

function matchesProfile(cmd, profile) {
  const arg = '--user-data-dir=' + profile
  let index = cmd.indexOf(arg)
  while (index !== -1) {
    const next = cmd[index + arg.length]
    if (next === undefined || next === '\0' || next === ' ') return true
    index = cmd.indexOf(arg, index + 1)
  }
  return false
}

// Keep Chrome in the caller's process group so the parallel runner can still
// stop it. Find its child processes through this launch's unique profile.
function browserProcesses(state) {
  const found = new Map()
  if (process.platform !== 'linux') return found
  let names
  try { names = readdirSync('/proc') } catch { return found }
  const all = []
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue
    try {
      const stat = readFileSync('/proc/' + name + '/stat', 'utf8')
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      if (fields[0] === 'Z') continue
      const cmd = readFileSync('/proc/' + name + '/cmdline', 'utf8')
      all.push({ pid: Number(name), ppid: Number(fields[1]), started: fields[19], cmd })
    } catch {}
  }
  for (const p of all) {
    if (p.pid === process.pid) continue
    if (matchesProfile(p.cmd, state.profile) ||
        (state.chrome && !state.exited && p.pid === state.chrome.pid)) {
      found.set(p.pid, p)
    }
  }
  let changed = true
  while (changed) {
    changed = false
    for (const p of all) {
      if (!found.has(p.pid) && found.has(p.ppid) && p.pid !== process.pid) {
        found.set(p.pid, p)
        changed = true
      }
    }
  }
  return found
}

function killBrowser(state, signal = 'SIGKILL') {
  const found = browserProcesses(state)
  try { state.chrome?.kill(signal) } catch {}
  for (const pid of found.keys()) {
    try { process.kill(pid, signal) } catch {}
  }
}

export async function removeProfile(profile, remove = rm) {
  if (!profiles.has(profile)) throw new Error('refusing to remove a directory not created as a Chrome test profile')
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await remove(profile, { recursive: true, force: true })
      profiles.delete(profile)
      return true
    } catch (err) {
      if (TRANSIENT_REMOVAL_ERRORS.has(err.code) && attempt < 7) {
        await sleep(50 * (attempt + 1))
        continue
      }
      console.error('could not remove Chrome test profile ' + profile + ': ' + err.message)
      return false
    }
  }
  return false
}

function printStderr(state, message) {
  const lines = state.stderr.trimEnd().split(/\r?\n/).slice(-30)
  let tail = lines.join('\n').slice(-4000).trim()
  if (!tail) tail = '(empty)'
  console.error(message + '\nChrome stderr:\n' + tail)
}

async function stop(state, signal = 'SIGKILL') {
  if (state.chrome) {
    killBrowser(state, signal)
    if (signal !== 'SIGKILL') await within(state.exitedPromise, 1000)
    if (!state.exited || browserProcesses(state).size) killBrowser(state)
    await within(state.exitedPromise, 2000)
    // The Chrome wrapper forwards stderr through a child process.
    await within(state.closedPromise, 200)
  }
}

async function cleanup(state, signal = 'SIGKILL') {
  if (state.closing) return state.closing
  state.closing = (async () => {
    await stop(state, signal)
    state.chrome?.stderr?.destroy()
    await removeProfile(state.profile)
    active.delete(state)
  })()
  return state.closing
}

async function launch(chromeBin, extraArgs, windowSize, timeoutMs, attempt) {
  const profile = await mkdtemp(join(tmpdir(), 'quotient-e2e-'))
  profiles.add(profile)
  const controller = new AbortController()
  const state = { profile, stderr: '', chrome: null, exited: false, failure: null, closing: null }
  active.add(state)
  let timer
  try {
    let resolveExit, resolveClose
    state.exitedPromise = new Promise(r => { resolveExit = r })
    state.closedPromise = new Promise(r => { resolveClose = r })
    const fail = err => {
      state.failure ||= err
      controller.abort(state.failure)
    }
    try {
      state.chrome = spawn(chromeBin, [
        '--headless=new', '--no-sandbox', '--disable-gpu-sandbox',
        '--no-first-run', '--no-default-browser-check', '--disable-extensions',
        ...extraArgs,
        '--user-data-dir=' + profile,
        '--remote-debugging-port=0', '--window-size=' + windowSize, 'about:blank',
      ], { stdio: ['ignore', 'ignore', 'pipe'] })
    } catch (err) {
      state.exited = true
      resolveExit()
      resolveClose()
      throw err
    }
    const chrome = state.chrome
    chrome.stderr.setEncoding('utf8')
    chrome.stderr.on('data', chunk => { state.stderr = (state.stderr + chunk).slice(-12000) })
    chrome.stderr.on('error', () => {})
    chrome.on('error', err => {
      state.exited = true
      resolveExit()
      fail(new Error('could not start Chrome: ' + err.message))
    })
    chrome.on('exit', (code, signal) => {
      state.exited = true
      resolveExit()
      fail(new Error('Chrome exited ' + (signal ? 'on signal ' + signal : 'with code ' + code)))
    })
    chrome.on('close', resolveClose)
    timer = setTimeout(() => fail(new Error('DevTools did not respond within ' + (timeoutMs / 1000) + ' s')), timeoutMs)

    let port = 0
    while (true) {
      if (controller.signal.aborted) throw controller.signal.reason
      try {
        if (!port) {
          const text = await abortable(readFile(join(profile, 'DevToolsActivePort'), 'utf8'), controller.signal)
          const first = text.split(/\r?\n/)[0]
          const value = Number(first)
          if (/^\d+$/.test(first) && value > 0 && value <= 65535) port = value
        }
        if (port) {
          const response = await abortable(fetch('http://127.0.0.1:' + port + '/json', {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]),
          }), controller.signal)
          if (response.ok) {
            const targets = await abortable(response.json(), controller.signal)
            const page = Array.isArray(targets) && targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl)
            if (page && !controller.signal.aborted) {
              browsers.set(chrome, state)
              return { chrome, page, profile, port }
            }
          } else {
            await response.body?.cancel()
          }
        }
      } catch {
        if (controller.signal.aborted) throw controller.signal.reason
      }
      await abortable(new Promise(resolve => {
        const t = setTimeout(done, 100)
        function done() {
          clearTimeout(t)
          controller.signal.removeEventListener('abort', done)
          resolve()
        }
        controller.signal.addEventListener('abort', done, { once: true })
      }), controller.signal)
    }
  } catch (err) {
    clearTimeout(timer)
    await stop(state)
    const next = attempt < ATTEMPTS ? '; relaunching with a fresh profile' : ''
    printStderr(state, 'Chrome startup attempt ' + attempt + '/' + ATTEMPTS + ' failed: ' + err.message + next)
    await cleanup(state)
    controller.abort()
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export async function openBrowser(chromeBin, extraArgs = [], { windowSize = '1280,900', timeoutMs = STARTUP_TIMEOUT_MS } = {}) {
  let last
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      return await launch(chromeBin, extraArgs, windowSize, timeoutMs, attempt)
    } catch (err) {
      last = err
      if (attempt < ATTEMPTS) await sleep(300)
    }
  }
  throw new Error('Chrome DevTools endpoint never came up after ' + ATTEMPTS + ' attempts: ' + last.message, { cause: last })
}

export async function closeChrome(chrome, { failed = false, signal = 'SIGKILL' } = {}) {
  if (!chrome) return
  const state = browsers.get(chrome)
  if (!state) throw new Error('Chrome process was not started by the shared launcher')
  if (state.closing) return state.closing
  await stop(state, signal)
  if (failed || state.failure && !state.expectedClose) {
    printStderr(state, 'Chrome diagnostics for failed browser check')
  }
  await cleanup(state)
}

process.on('exit', () => {
  for (const state of active) {
    killBrowser(state)
    if (profiles.has(state.profile)) {
      try {
        rmSync(state.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
      } catch (err) {
        try { process.stderr.write('could not remove Chrome test profile: ' + err.message + '\n') } catch {}
      }
    }
  }
})

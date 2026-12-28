#!/usr/bin/env node
// QT-112 end-to-end browser smoke checks against the real production
// ui.web bundle (scripts/build-ui-web.sh output). Serves the bundle on a
// local port, opens it in headless Chrome through the DevTools protocol,
// and drives the user journey with real pointer and keyboard input.
//
// Playwright is not a dependency of this repo and GitHub Actions has no
// Playwright install step, so this runner speaks the DevTools protocol
// directly with Node's built-in WebSocket, the same way
// scripts/check-graph-perf.mjs does. tests/e2e/quotient.spec.mjs runs the
// same journey through Playwright when Playwright is installed locally.
//
// Every scenario fails on any uncaught page error, console error, or
// WebAssembly trap. Canvas text is read by recording fillText calls on
// the label canvases, because the Blood UI paints its text there.
//
// Usage: node scripts/check-e2e.mjs [WEB_DIR]
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-check/web'))

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wgsl': 'text/plain; charset=utf-8',
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

export function findChrome() {
  const candidates = [process.env.CHROME_BIN, '/usr/bin/google-chrome', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome'].filter(Boolean)
  for (const c of candidates) {
    if (c.includes('/')) {
      if (existsSync(c)) return c
      continue
    }
    const r = spawnSync('sh', ['-c', 'command -v "$1"', 'sh', c], { encoding: 'utf8' })
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim()
  }
  return null
}

// Serves the built bundle unchanged. /favicon.ico gets an empty 204 so the
// browser's automatic icon request does not log a 404 console error.
export async function serveBundle(dir) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (path === '/favicon.ico') {
        res.writeHead(204)
        res.end()
        return
      }
      const file = resolve(join(dir, path === '/' ? 'index.html' : path))
      if (!file.startsWith(resolve(dir))) throw new Error('bad path')
      const info = await stat(file)
      if (!info.isFile()) throw new Error('not a file')
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(await readFile(file))
    } catch {
      res.writeHead(404)
      res.end('not found')
    }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return server
}

// Records every label drawn on the canvases so tests can read painted text.
export const RECORDER = `(() => {
  if (window.__e2eTexts) return
  window.__e2eTexts = []
  const orig = CanvasRenderingContext2D.prototype.fillText
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
    window.__e2eTexts.push({ canvas: this.canvas ? this.canvas.id : '', text: String(text), x: x, y: y })
    return orig.apply(this, arguments)
  }
  window.__e2eTraps = []
  window.addEventListener('error', e => {
    const msg = String(e.message || e.error || '')
    if (/RuntimeError|unreachable|trap|out of bounds/i.test(msg)) window.__e2eTraps.push(msg)
  })
  window.addEventListener('unhandledrejection', e => {
    const msg = String((e.reason && (e.reason.message || e.reason)) || '')
    if (/RuntimeError|unreachable|trap|out of bounds/i.test(msg)) window.__e2eTraps.push(msg)
  })
})()`

async function launchChrome(chromeBin, attempt) {
  const dbgPort = 9300 + Math.floor(Math.random() * 500)
  const profile = await mkdtemp(join(tmpdir(), 'quotient-e2e-'))
  const chrome = spawn(chromeBin, [
    '--headless=new', '--no-sandbox', '--disable-gpu-sandbox',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--user-data-dir=' + profile,
    '--remote-debugging-port=' + dbgPort, '--window-size=1280,900', 'about:blank',
  ], { stdio: 'ignore' })
  // DevTools startup can be slow on a loaded CI runner, so poll for up to
  // 30 seconds and let the caller relaunch if it never answers.
  const tries = 150
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch('http://127.0.0.1:' + dbgPort + '/json')
      if (r.ok) {
        const targets = await r.json()
        const page = targets.find(t => t.type === 'page')
        if (page) return { chrome, page, profile }
      }
    } catch {}
    if (chrome.exitCode !== null) break
    await sleep(200)
  }
  chrome.kill('SIGKILL')
  await rm(profile, { recursive: true, force: true })
  throw new Error('Chrome DevTools endpoint never came up (attempt ' + attempt + ')')
}

export async function openBrowser(chromeBin) {
  let last = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await launchChrome(chromeBin, attempt)
    } catch (err) {
      last = err
      await sleep(500)
    }
  }
  throw last
}

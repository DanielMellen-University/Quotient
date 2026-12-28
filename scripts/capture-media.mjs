#!/usr/bin/env node
// Captures the live Quotient ui.web app in headless Chrome for the demo
// media under docs/media (QT-113). Serves the built bundle, drives the
// Solve and Graph tabs with real pointer input through the DevTools
// protocol, and writes 2x crops of the app surface to the output folder.
//
// Usage: node scripts/capture-media.mjs [WEB_DIR] [OUT_DIR]
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, stat, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, extname, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const webDir = resolve(process.argv[2] || join(root, 'build/ui-web'))
const outDir = resolve(process.argv[3] || join(root, 'build/media-frames'))
const sleep = ms => new Promise(r => setTimeout(r, ms))

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.wgsl': 'text/plain; charset=utf-8',
}

function findChrome() {
  for (const c of [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (c && existsSync(c)) return c
  }
  throw new Error('no Chrome or Chromium binary found')
}

async function serveBundle(dir) {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (path === '/favicon.ico') { res.writeHead(204); res.end(); return }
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

async function launchChrome(bin) {
  const port = 9400 + Math.floor(Math.random() * 400)
  const profile = await mkdtemp(join(tmpdir(), 'quotient-media-'))
  const chrome = spawn(bin, [
    '--headless=new', '--no-sandbox', '--disable-gpu-sandbox', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + port,
    '--window-size=1280,900', 'about:blank',
  ], { stdio: 'ignore' })
  for (let i = 0; i < 150; i++) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json()
      const page = targets.find(t => t.type === 'page')
      if (page) return { chrome, page, profile }
    } catch {}
    if (chrome.exitCode !== null) break
    await sleep(200)
  }
  chrome.kill('SIGKILL')
  await rm(profile, { recursive: true, force: true })
  throw new Error('Chrome DevTools endpoint never came up')
}

class Session {
  constructor(ws) {
    this.ws = ws
    this.seq = 0
    this.pending = new Map()
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg)
        this.pending.delete(msg.id)
      }
    }
  }
  send(method, params = {}) {
    const id = ++this.seq
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error('timed out: ' + method)) }, 20000)
      this.pending.set(id, m => { clearTimeout(timer); res(m) })
    })
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error('evaluate threw: ' + r.result.exceptionDetails.text)
    return r.result?.result?.value
  }
}


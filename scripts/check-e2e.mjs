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


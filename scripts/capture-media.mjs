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


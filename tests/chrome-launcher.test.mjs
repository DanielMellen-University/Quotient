import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync, chmodSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openBrowser, closeChrome, removeProfile } from '../scripts/chrome-launcher.mjs'

const chrome = process.env.CHROME_BIN || '/usr/bin/google-chrome'

function fixture(t, modes) {
  const dir = mkdtempSync(join(tmpdir(), 'qct-'))
  const log = join(dir, 'launches')
  const bin = join(dir, 'chrome')
  writeFileSync(log, '')
  writeFileSync(join(dir, 'modes'), modes.join(String.fromCharCode(10)) + String.fromCharCode(10))
  writeFileSync(join(dir, 'chrome-path'), chrome)
  copyFileSync(new URL('./fixtures/chrome-startup.sh', import.meta.url), bin)
  chmodSync(bin, 0o755)
  const errors = []
  t.mock.method(console, 'error', (...args) => { errors.push(args.join(' ')) })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const launches = () => readFileSync(log, 'utf8').trim().split(String.fromCharCode(10)).filter(Boolean)
  return { dir, bin, errors, launches }
}

function alive(pid) {
  try {
    const stat = readFileSync('/proc/' + pid + '/stat', 'utf8')
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0] !== 'Z'
  } catch { return false }
}

test('starts Chrome in a unique profile and removes it on close', async t => {
  const f = fixture(t, [])
  const a = await openBrowser(chrome)
  let b
  try {
    b = await openBrowser(chrome)
    assert.notEqual(a.profile, b.profile)
    assert.notEqual(a.port, b.port)
    assert(existsSync(a.profile))
    assert.equal(a.page.type, 'page')
  } finally {
    await closeChrome(a.chrome)
    await closeChrome(b?.chrome)
  }
  assert(!existsSync(a.profile))
  assert(!existsSync(b.profile))
  assert(!alive(a.chrome.pid))
  assert.deepEqual(f.errors, [])
});

for (const mode of ['exit', 'hang']) {
  test('relaunches once with a fresh profile after Chrome ' + mode, async t => {
    const f = fixture(t, [mode, 'chrome'])
    const browser = await openBrowser(f.bin, [], { timeoutMs: mode === 'hang' ? 8000 : 40000 })
    try {
      const launches = f.launches()
      assert.equal(launches.length, 2)
      assert.notEqual(launches[0], launches[1])
      assert(!existsSync(launches[0]))
      assert.equal(browser.profile, launches[1])
      assert.match(f.errors.join(' '), /Chrome stderr:/)
      assert(f.errors.join(' ').includes('simulated Chrome ' + mode + ' on attempt 1'))
    } finally {
      await closeChrome(browser.chrome)
    }
    assert(!existsSync(browser.profile))
  })
}

test('fails after two unsuccessful launches and prints both diagnostics', async t => {
  const f = fixture(t, ['exit', 'exit', 'chrome'])
  await assert.rejects(openBrowser(f.bin), /Chrome DevTools endpoint never came up after 2 attempts/)
  const launches = f.launches()
  assert.equal(launches.length, 2)
  assert.notEqual(launches[0], launches[1])
  for (const profile of launches) assert(!existsSync(profile))
  assert.equal(f.errors.length, 2)
  assert.match(f.errors[0], /simulated Chrome exit on attempt 1/)
  assert.match(f.errors[1], /simulated Chrome exit on attempt 2/)
});

test('reports a missing Chrome executable', async t => {
  const f = fixture(t, [])
  await assert.rejects(openBrowser(join(f.dir, 'missing')), /ENOENT/)
  assert.equal(f.errors.length, 2)
});

for (const persistent of [false, true]) {
  test(persistent ? 'tolerates persistent profile removal races' : 'retries profile removal after ENOTEMPTY', async t => {
    const f = fixture(t, [])
    const browser = await openBrowser(chrome)
    await assert.rejects(removeProfile(f.dir), /refusing to remove/)
    assert(existsSync(f.dir))
    browser.chrome.kill('SIGKILL')
    let calls = 0
    const result = await removeProfile(browser.profile, async (path, options) => {
      calls++
      if (persistent || calls <= 2) throw Object.assign(new Error('simulated nonempty profile'), { code: 'ENOTEMPTY' })
      await rm(path, options)
    })
    assert.equal(result, !persistent)
    assert.equal(calls, persistent ? 8 : 3)
    await closeChrome(browser.chrome)
    assert(!existsSync(browser.profile))
    assert.equal(f.errors.length, persistent ? 1 : 0)
  })
}

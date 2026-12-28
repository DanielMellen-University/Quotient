// QT-112 Playwright smoke journey against the real production ui.web
// bundle. Run with: npx playwright test -c playwright.config.mjs
// CI uses scripts/check-e2e.mjs, which drives the same journey through
// the Chrome DevTools protocol without installing Playwright.
import { test, expect } from 'playwright/test'

const controls = page => page.locator('#surface button:visible, #surface input:visible')

async function control(page, label) {
  const all = controls(page)
  const n = await all.count()
  for (let i = 0; i < n; i++) {
    const el = all.nth(i)
    const aria = (await el.getAttribute('aria-label')) || ''
    const tag = await el.evaluate(e => e.tagName)
    const text = tag === 'INPUT' ? '' : ((await el.textContent()) || '').trim()
    if ((aria || text) === label) return el
  }
  return null
}

async function clickLabel(page, label) {
  const el = await control(page, label)
  expect(el, 'control ' + label).not.toBeNull()
  const box = await el.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(350)
}

async function replaceField(page, label, text) {
  await clickLabel(page, label)
  await page.keyboard.press('Control+A')
  await page.keyboard.insertText(text)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
}

async function painted(page) {
  return page.evaluate(() => window.__e2eTexts.map(t => String(t)))
}

async function graphBox(page) {
  const box = await page.locator('#graph-canvas').boundingBox()
  if (!box || box.width < 300 || box.height < 200) throw new Error('graph canvas not visible')
  return box
}

test('Quotient production web build smoke journey', async ({ page }) => {
  const pageErrors = []
  const consoleErrors = []
  page.on('pageerror', e => pageErrors.push(String(e.message || e)))
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  await page.addInitScript(() => {
    window.__e2eTexts = []
    const orig = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text) {
      window.__e2eTexts.push(String(text))
      return orig.apply(this, arguments)
    }
  })
  await page.route('**/favicon.ico', route => route.fulfill({ status: 204, body: '' }))

  await test.step('boot', async () => {
    await page.goto('/index.html')
    await expect(page.locator('#surface[data-ready="true"]')).toBeVisible()
    expect(await control(page, 'Solve now')).not.toBeNull()
    expect(await page.locator('#error').isHidden()).toBe(true)
  })

  await test.step('solve with steps', async () => {
    await clickLabel(page, 'x^2 - 5x + 6 = 0')
    await clickLabel(page, 'Solve now')
    await expect(page.locator('.answer')).toHaveText('x = 2, x = 3')
    await expect(page.locator('.steps-head h2')).toHaveText('Steps')
    expect(await page.locator('.step').count()).toBeGreaterThanOrEqual(3)
    expect(await control(page, 'Graph this')).not.toBeNull()
  })

  await test.step('Graph this pins roots', async () => {
    await clickLabel(page, 'Graph this')
    const graph = await control(page, 'Graph')
    expect(await graph.getAttribute('aria-pressed')).toBe('true')
    const texts = await painted(page)
    expect(texts.join(' ')).toContain('(2, 0)')
    expect(texts.join(' ')).toContain('(3, 0)')
  })

  await test.step('polar curve', async () => {
    await clickLabel(page, 'Reset view')
    const before = await page.locator('#graph-canvas').screenshot()
    await replaceField(page, 'Math input 1', 'r = 2*cos(3*theta)')
    await expect(page.locator('.row .tag')).toHaveText('polar')
    const after = await page.locator('#graph-canvas').screenshot()
    expect(Buffer.compare(before, after)).not.toBe(0)
  })

  await test.step('scrub slider', async () => {
    await replaceField(page, 'Math input 1', 'a*sin(x)')
    await clickLabel(page, 'Add slider: a')
    const value = await control(page, 'Slider value-a')
    expect(value).not.toBeNull()
    const before = await value.inputValue()
    const track = await (await control(page, 'Slider a')).boundingBox()
    expect(track).not.toBeNull()
    await page.mouse.move(track.x + track.width * 0.55, track.y + track.height / 2)
    await page.mouse.down()
    await page.mouse.move(track.x + track.width * 0.85, track.y + track.height / 2, { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(300)
    expect(await (await control(page, 'Slider value-a')).inputValue()).not.toBe(before)
  })

  await test.step('curve Derivative', async () => {
    const g = await graphBox(page)
    await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2)
    await page.waitForTimeout(300)
    await clickLabel(page, 'Derivative')
    await expect(page.locator('#toast')).toContainText('d/dx')
    expect(await (await control(page, 'Math input 2')).inputValue()).toBe('a * cos(x)')
  })

  await test.step('dark mode', async () => {
    await clickLabel(page, 'Dark mode: on')
    expect(await control(page, 'Dark mode: off')).not.toBeNull()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await clickLabel(page, 'Dark mode: off')
    expect(await control(page, 'Dark mode: on')).not.toBeNull()
  })

  expect(pageErrors, 'uncaught page errors').toEqual([])
  expect(consoleErrors, 'console errors').toEqual([])
})

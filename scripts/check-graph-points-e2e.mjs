// QT216 coverage against the same compiled bundle used by the app.
import assert from 'node:assert/strict'

async function graph(page) {
  await page.load()
  await page.clickLabel('Graph')
  await page.clickLabel('Reset view')
}

async function control(page, selector) {
  const box = await page.evaluate('(() => {const e = document.querySelector(' + JSON.stringify(selector) +
    '); if (!e) return null; e.scrollIntoView({block:"nearest"}); const r=e.getBoundingClientRect();' +
    'return r.width && r.height ? [r.x+r.width/2,r.y+r.height/2] : null})()')
  assert.ok(box, 'missing graph control: ' + selector)
  await page.clickAt(...box)
}

async function world(page, x, y) {
  const box = await page.evaluate('(() => { const r=document.querySelector("#graph-canvas").getBoundingClientRect(); return [r.left,r.top,r.width,r.height] })()')
  const unit = Math.min(box[2], box[3]) / 16
  return [box[0] + box[2] / 2 + x * unit, box[1] + box[3] / 2 - y * unit]
}

async function hover(page, x, y) {
  const [sx, sy] = await world(page, x, y)
  await page.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx, y: sy })
}

async function painted(page, text) {
  await page.waitFor(async () => (await page.paintedTexts()).includes(text), 3500, 'not painted: ' + text)
}

async function pointListScenario(page) {
  await graph(page)
  await page.replaceField('Math input 1', '[(1,2),(-3,3)]')
  await page.resetPainted()
  await hover(page, 1, 2)
  await painted(page, '(1, 2)')
  await page.resetPainted()
  await hover(page, -3, 3)
  await painted(page, '(-3, 3)')
  await page.clickAt(...await world(page, -3, 3))
  await page.waitFor(() => page.evaluate('document.querySelector("#point-inspection-status").textContent === "(-3, 3)"'),
    3000, 'selected point was not announced')
  await page.resetPainted()
  await hover(page, 3, -2)
  await painted(page, '(-3, 3)')
  return 'both list members plotted through compiled math; hover and click inspection'
}

export const graphPointScenarios = [
  { name: 'QT216 real point-list rendering and inspection', fn: pointListScenario },
]

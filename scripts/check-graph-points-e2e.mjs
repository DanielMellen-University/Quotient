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

async function typeField(page, selector, value) {
  await control(page, selector)
  await page.key('a', 2)
  await page.s.send('Input.insertText', { text: value })
}

async function option(page, selector, value) {
  await control(page, selector)
  await page.evaluate('(() => {const e=document.querySelector(' + JSON.stringify(selector) + '); e.value=' +
    JSON.stringify(value) + '; e.dispatchEvent(new Event("input",{bubbles:true})); e.blur()})()')
}

async function labelScenario(page) {
  await graph(page)
  const row = '.row[data-number="1"]'
  await page.replaceField('Math input 1', '(1,2)')
  await page.replaceField('Math input 2', 'y=a*x')
  await page.clickLabel('Add slider: a')
  await page.replaceField('Slider value-a', '2')
  await control(page, row + ' .point-label-controls summary')
  await typeField(page, row + ' [data-point-label="text"]', 'Point A')
  await page.resetPainted()
  await hover(page, 1, 2)
  await painted(page, 'Point A  (1, 2)')
  await typeField(page, row + ' [data-point-label="text"]', 'Area: ' + '$' + '{a}')
  await option(page, row + ' [data-point-label="position"]', 'right')
  await option(page, row + ' [data-point-label="size"]', 'large')
  await option(page, row + ' [data-point-label="visibility"]', 'always')
  await painted(page, 'Area: 2')
  await page.resetPainted()
  await page.replaceField('Slider value-a', '3')
  await page.key('Tab')
  await painted(page, 'Area: 3')
  const point = await world(page, 1, 2)
  const root = await page.evaluate('document.querySelector("#graph-canvas").getBoundingClientRect().x')
  const labelX = await page.evaluate('window.__e2eTexts.findLast(v=>v.text === "Area: 3").x')
  assert.ok(root + labelX > point[0], 'right-positioned label was not right of its point')
  await option(page, row + ' [data-point-label="visibility"]', 'hidden')
  await page.resetPainted()
  await hover(page, 1, 2)
  await painted(page, '(1, 2)')
  assert.ok(!(await page.paintedTexts()).some(text => text.includes('Area:')), 'hidden label still painted')
  return 'static text, live slider template, right and large choices, hidden label retains coordinates'
}

graphPointScenarios.push({ name: 'QT216 static and live point labels through the graph controls', fn: labelScenario })

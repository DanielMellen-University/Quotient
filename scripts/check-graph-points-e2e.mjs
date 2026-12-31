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

async function changeSlider(page, value) {
  const selector = '#sliders .slider[data-param=a] .slider-value'
  const input = 'document.querySelector(' + JSON.stringify(selector) + ')'
  assert.equal(await page.evaluate('(() => {const e=' + input +
    '; if (!e) return false; e.scrollIntoView({block:"nearest"}); e.focus(); e.select();' +
    'return document.activeElement === e})()'), true)
  await page.s.send('Input.insertText', { text: String(value) })
  assert.equal(await page.evaluate(input + '.value'), String(value))
  await page.evaluate(input + '.blur()')
  await page.waitFor(() => page.evaluate('Number(document.querySelector("#sliders .slider[data-param=a] input[type=range]").value) === ' + value),
    6000, 'the slider did not commit its numeric input')
}

async function labelScenario(page) {
  await graph(page)
  const row = '.row[data-number="1"]'
  await page.replaceField('Math input 1', '(1,2)')
  await page.replaceField('Math input 2', 'y=a*x')
  await page.clickLabel('Add slider: a')
  await changeSlider(page, 2)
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
  await page.clickAt(...await world(page, 1, 2))
  assert.equal(await page.evaluate('document.querySelector("#point-inspection-status").textContent'), 'Area: 2 (1, 2)')
  await page.resetPainted()
  await changeSlider(page, 3)
  await painted(page, 'Area: 3')
  assert.equal(await page.evaluate('document.querySelector("#point-inspection-status").textContent'), 'Area: 3 (1, 2)')
  const point = await world(page, 1, 2)
  const root = await page.evaluate('document.querySelector("#graph-canvas").getBoundingClientRect().x')
  const labelX = await page.evaluate('window.__e2eTexts.findLast(v=>v.text === "Area: 3").x')
  assert.ok(root + labelX > point[0], 'right-positioned label was not right of its point')
  await option(page, row + ' [data-point-label="visibility"]', 'hidden')
  await page.resetPainted()
  await hover(page, 1, 2)
  await painted(page, '(1, 2)')
  assert.ok(!(await page.paintedTexts()).some(text => text.includes('Area:')), 'hidden label still painted')
  assert.equal(await page.evaluate('document.querySelector("#point-inspection-status").textContent'), '(1, 2)')
  await page.clickAt(...await world(page, 4, -4))
  assert.equal(await page.evaluate('document.querySelector("#point-inspection-status").textContent'), '')
  await page.clickAt(...await world(page, 1, 2))
  await page.key('Escape')
  assert.equal(await page.evaluate('document.querySelector("#point-inspection-status").textContent'), '')
  return 'static and live slider labels, visibility, position and size; point announcements update and clear'
}

graphPointScenarios.push({ name: 'QT216 static and live point labels through the graph controls', fn: labelScenario })

async function tableScenario(page) {
  await graph(page)
  await control(page, '#add-row')
  await control(page, '#add-item-menu [data-type="table"]')
  const row = '.row[data-type="table"]'
  const cell = (axis, i) => row + ' [data-point-cell="' + axis + '"][data-point-index="' + i + '"]'
  await typeField(page, cell('x', 0), '-3')
  await typeField(page, cell('y', 0), '1')
  await page.resetPainted()
  await hover(page, -3, 1)
  await painted(page, '(-3, 1)')
  const [sx, sy] = await world(page, -3, 1)
  await page.clickAt(sx + 11.5, sy)
  assert.equal(await page.evaluate('document.querySelector("#curve-menu").hidden'), true)
  await control(page, row + ' .point-table-add')
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'x coordinate 2')
  await typeField(page, cell('x', 1), '1e999')
  assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(cell('x', 1)) + ').getAttribute("aria-invalid")'), 'true')
  await control(page, row + ' .point-table-add')
  assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(cell('x', 1)) + ').getAttribute("aria-invalid")'), 'true')
  await control(page, row + ' .point-table-delete[data-point-index="2"]')
  await typeField(page, cell('x', 1), '2')
  await typeField(page, cell('y', 1), '-2')
  await page.resetPainted()
  await hover(page, 2, -2)
  await painted(page, '(2, -2)')
  await control(page, row + ' .point-label-controls summary')
  await typeField(page, row + ' [data-point-label="text"]', 'Measured')
  await option(page, row + ' [data-point-label="visibility"]', 'always')
  await painted(page, 'Measured')
  await control(page, row + ' .point-table-delete[data-point-index="0"]')
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'x coordinate 1')
  await page.resetPainted()
  await hover(page, 2, -2)
  await painted(page, '(2, -2)')
  await page.clickAt(...await world(page, 2, -2))
  assert.equal(await page.evaluate('document.querySelector("#point-inspection-status").textContent'), 'Measured (2, -2)')
  await control(page, row + ' .swatch')
  assert.equal(await page.evaluate('document.querySelector("#point-inspection-status").textContent'), '')
  await page.resetPainted()
  await hover(page, 2, -2)
  await page.clickLabel('Reset view')
  assert.ok(!(await page.paintedTexts()).includes('Measured'), 'hidden table point label still painted')
  return 'add, validate, label and remove table pairs; focus and hide preserve the graph'
}

graphPointScenarios.push({ name: 'QT216 editable table coordinates through the compiled graph', fn: tableScenario })

async function folderPointScenario(page) {
  await graph(page)
  const expression = '.row[data-number="2"]'
  const table = '.row[data-type="table"]'
  const folder = '.row[data-type="folder"]'
  const status = () => page.evaluate('document.querySelector("#point-inspection-status").textContent')
  async function moveIntoFolder(row) {
    await control(page, row + ' .row-reorder')
    for (const type of ['rawKeyDown', 'keyUp']) {
      await page.s.send('Input.dispatchKeyEvent', {
        type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, modifiers: 1,
      })
    }
  }
  await page.replaceField('Math input 2', '(-3,1)')
  await control(page, '#add-row')
  await control(page, '#add-item-menu [data-type="table"]')
  await typeField(page, table + ' [data-point-cell="x"]', '3')
  await typeField(page, table + ' [data-point-cell="y"]', '2')
  await control(page, '#add-row')
  await control(page, '#add-item-menu [data-type="folder"]')
  await moveIntoFolder(table)
  await moveIntoFolder(expression)
  assert.equal(await page.evaluate('document.querySelector(".folder-count").textContent'), '2 items')
  await page.clickAt(...await world(page, 3, 2))
  assert.equal(await status(), '(3, 2)')
  await control(page, folder + ' .folder-collapse')
  assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(table) + ').hidden'), true)
  assert.equal(await status(), '(3, 2)', 'collapse is a rail-only projection')
  await control(page, folder + ' .swatch')
  assert.equal(await status(), '', 'hiding the folder clears its selected table point')
  await page.clickAt(...await world(page, -3, 1))
  assert.equal(await status(), '', 'hidden expression point is no longer hittable')
  await page.clickAt(...await world(page, 3, 2))
  assert.equal(await status(), '', 'hidden table point is no longer hittable')
  await control(page, folder + ' .folder-collapse')
  await control(page, table + ' .swatch')
  await control(page, folder + ' .swatch')
  await page.clickAt(...await world(page, -3, 1))
  assert.equal(await status(), '(-3, 1)', 'the individually shown expression point returns')
  await page.clickAt(...await world(page, 3, 2))
  assert.equal(await status(), '', 'the individually hidden table does not return')
  await control(page, table + ' .swatch')
  await page.clickAt(...await world(page, 3, 2))
  assert.equal(await status(), '(3, 2)', 'reenabling the table restores its stored coordinates')
  return 'actual expression and table points honor folder visibility, collapse and independent switches'
}

graphPointScenarios.push({ name: 'QT216 and QT214 preserve point ownership through folder visibility', fn: folderPointScenario })

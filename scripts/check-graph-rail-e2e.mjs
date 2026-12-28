// QT-213 production browser scenarios, using the shared UI harness.
import assert from 'node:assert/strict'

async function click(page, selector) {
  const center = await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return null
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const rect = el.getBoundingClientRect()
    return [rect.x + rect.width / 2, rect.y + rect.height / 2]
  })()`)
  assert.ok(center, 'missing control: ' + selector)
  await page.clickAt(...center)
}

async function key(page, name, code, virtualKey, modifiers = 0) {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await page.s.send('Input.dispatchKeyEvent', { type, key: name, code, windowsVirtualKeyCode: virtualKey, modifiers })
  }
}

function rows(page) {
  return page.evaluate(`[...document.querySelectorAll('#rows > .row')].map(el => ({
    id: Number(el.dataset.id), number: Number(el.dataset.number), color: Number(el.dataset.color),
    type: el.dataset.type, source: el.querySelector('.row-input')?.value ?? null,
    visible: el.querySelector('.swatch').getAttribute('aria-pressed') === 'true',
  }))`)
}

async function graph(page) {
  await page.load()
  await page.clickLabel('Graph')
}

async function add(page, type) {
  await click(page, '#add-row')
  await click(page, '#add-item-menu [data-type="' + type + '"]')
}

async function testKinds(page) {
  await graph(page)
  await click(page, '#add-row')
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('#add-item-menu [role="menuitem"]')].map(
    el => [el.dataset.type, el.getAttribute('aria-keyshortcuts')])`),
  [['expression', 'E'], ['note', 'N'], ['table', 'T'], ['folder', 'F'], ['image', 'I']])
  await click(page, '#add-item-menu [data-type="expression"]')
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Math input 3')
  for (const type of ['note', 'table', 'folder', 'image']) await add(page, type)
  assert.deepEqual((await rows(page)).map(r => r.type), ['expression', 'expression', 'expression', 'note', 'table', 'folder', 'image'])
  assert.deepEqual((await rows(page)).map(r => r.number), [1, 2, 3, 4, 5, 6, 7])
  assert.equal(await page.evaluate('document.querySelector(".row-image-placeholder").textContent'), 'No image')
  assert.equal(await page.evaluate('document.querySelector(".row-table-preview").rows.length'), 2)
  return 'five typed additions, stable identity, no imported image'
}

async function testShortcuts(page) {
  await graph(page)
  await key(page, 'A', 'KeyA', 65, 9)
  assert.equal(await page.evaluate('document.activeElement.dataset.type'), 'expression')
  await key(page, 'ArrowUp', 'ArrowUp', 38)
  assert.equal(await page.evaluate('document.activeElement.dataset.type'), 'image')
  await page.key('Home')
  await key(page, 'ArrowDown', 'ArrowDown', 40)
  assert.equal(await page.evaluate('document.activeElement.dataset.type'), 'note')
  await page.key('Escape')
  assert.equal(await page.evaluate('document.activeElement.id'), 'add-row')
  assert.equal(await page.evaluate('document.getElementById("add-item-menu").hidden'), true)
  await key(page, 'ArrowUp', 'ArrowUp', 38)
  assert.equal(await page.evaluate('document.activeElement.dataset.type'), 'image')
  await key(page, 'n', 'KeyN', 78)
  assert.equal((await rows(page)).at(-1).type, 'note')
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Note 3')
  return 'direct shortcut, wrap, Home, Escape and focus recovery'
}

async function testVisibility(page) {
  await graph(page)
  await add(page, 'note')
  const before = await rows(page)
  await click(page, '.row[data-number="1"] .swatch')
  await click(page, '.row[data-type="note"] .swatch')
  assert.equal(await page.evaluate('document.querySelector(".row[data-type=note] .row-item-preview").hidden'), true)
  assert.equal(await page.evaluate('document.querySelectorAll("#legend .legend-item").length'), 1)
  assert.deepEqual(await rows(page), before.map((r, index) => ({ ...r, visible: index === 1 })))
  await click(page, '.row[data-type="note"] .swatch')
  await click(page, '.row[data-number="1"] .swatch')
  assert.equal(await page.evaluate('document.querySelector(".row[data-type=note] .row-item-preview").hidden'), false)
  assert.equal(await page.evaluate('document.querySelectorAll("#legend .legend-item").length'), 2)
  assert.deepEqual(await rows(page), before)
  return 'curve and note visibility change without losing source, color or number'
}

async function testReorder(page) {
  await graph(page)
  await add(page, 'note')
  await click(page, '.row[data-number="1"] .swatch')
  const before = await rows(page)
  const [fromX, fromY, toY] = await page.evaluate(`(() => {
    const from = document.querySelector('.row[data-number="1"] .row-reorder')
    from.scrollIntoView({ block: 'nearest' })
    window.__qt213OriginalInput = document.querySelector('.row[data-number="1"] input')
    const grip = from.getBoundingClientRect()
    const target = document.querySelector('.row[data-number="3"]').getBoundingClientRect()
    return [grip.x + grip.width / 2, grip.y + grip.height / 2, target.y + target.height * .8]
  })()`)
  await page.drag(fromX, fromY, fromX, toY)
  assert.deepEqual(await rows(page), [before[1], before[2], before[0]])
  assert.equal(await page.evaluate('window.__qt213OriginalInput === document.querySelector(\'.row[data-number="1"] input\')'), true)
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Move expression 1')
  await key(page, 'ArrowUp', 'ArrowUp', 38, 1)
  assert.deepEqual(await rows(page), [before[1], before[0], before[2]])
  await key(page, 'Enter', 'Enter', 13)
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-pressed")'), 'true')
  await key(page, 'ArrowUp', 'ArrowUp', 38)
  assert.deepEqual(await rows(page), before)
  await key(page, 'ArrowDown', 'ArrowDown', 40)
  assert.deepEqual(await rows(page), [before[1], before[0], before[2]])
  await page.key('Escape')
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-pressed")'), 'false')
  assert.equal(await page.evaluate('document.querySelector("#graph-list-status").textContent'), 'Expression 1 moved to position 2 of 3')
  return 'real pointer drag, keyboard moves, same editor DOM and graph identity'
}

async function testNarrow(page) {
  await graph(page)
  await page.s.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: false })
  try {
    await add(page, 'table')
    await click(page, '#add-row')
    const size = await page.evaluate(`(() => {
      const rail = document.getElementById('rail')
      const pane = document.getElementById('graph-pane')
      const canvas = document.getElementById('graph-canvas').getBoundingClientRect()
      const add = document.getElementById('add-item-menu').getBoundingClientRect()
      return { railWidth: rail.clientWidth, scrollWidth: rail.scrollWidth, graphWidth: canvas.width,
        graphTop: canvas.top, railBottom: rail.getBoundingClientRect().bottom,
        paneWidth: pane.clientWidth, addLeft: add.left, addRight: add.right }
    })()`)
    assert.equal(size.scrollWidth, size.railWidth)
    assert.ok(size.graphWidth >= size.paneWidth - 1)
    assert.ok(size.graphTop >= size.railBottom - 1)
    assert.ok(size.addLeft >= 0 && size.addRight <= 390)
    await page.key('Escape')
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  return '390px: no horizontal rail overflow or overlap with graph'
}

export const graphRailScenarios = [
  ['QT-213 Add Item creates every rail item type', testKinds],
  ['QT-213 Add Item supports keyboard shortcuts and dismissal', testShortcuts],
  ['QT-213 item visibility preserves row identity and contents', testVisibility],
  ['QT-213 pointer and keyboard reorder existing graph rows', testReorder],
  ['QT-213 mobile list and Add Item stay within the rail', testNarrow],
].map(([name, fn]) => ({ name, fn }))

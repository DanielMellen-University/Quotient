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
        graphBottom: canvas.bottom, railTop: rail.getBoundingClientRect().top,
        paneWidth: pane.clientWidth, addLeft: add.left, addRight: add.right }
    })()`)
    assert.equal(size.scrollWidth, size.railWidth)
    assert.ok(size.graphWidth >= size.paneWidth - 1)
    assert.ok(size.graphBottom <= size.railTop + 1)
    assert.ok(size.addLeft >= 0 && size.addRight <= 390)
    await page.key('Escape')
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  return '390px: no horizontal rail overflow or overlap with graph'
}

async function testMenuIsolation(page) {
  await graph(page)
  const hotkey = () => key(page, 'A', 'KeyA', 65, 9)
  const menuHidden = () => page.evaluate('document.querySelector("#add-item-menu").hidden')
  const paletteHidden = () => page.evaluate('document.querySelector("#command-palette").hidden')
  await key(page, 'k', 'KeyK', 75, 2)
  assert.equal(await paletteHidden(), false)
  await hotkey()
  assert.equal(await menuHidden(), true)
  assert.equal(await page.evaluate('document.activeElement.id'), 'palette-search')
  await page.key('Escape')

  await hotkey()
  assert.equal(await menuHidden(), false)
  await key(page, 'k', 'KeyK', 75, 4)
  assert.equal(await paletteHidden(), false)
  assert.equal(await menuHidden(), true)
  await page.key('Escape')
  assert.equal(await paletteHidden(), true)
  assert.equal(await menuHidden(), true)
  assert.equal(await page.evaluate('document.activeElement.id'), 'add-row')

  for (const shift of [0, 8]) {
    await hotkey()
    await page.key('Tab', shift)
    assert.equal(await menuHidden(), true)
    assert.equal(await page.evaluate('!document.querySelector("#add-item-menu").contains(document.activeElement)'), true)
  }
  await hotkey()
  await click(page, '#rail-toggle')
  assert.equal(await menuHidden(), true)
  await hotkey()
  assert.equal(await menuHidden(), true)
  await click(page, '#rail-open')
  await hotkey()
  await click(page, '.row[data-number="1"] .swatch')
  assert.equal(await menuHidden(), true)

  await hotkey()
  await key(page, '3', 'Digit3', 51, 1)
  assert.equal(await page.evaluate('document.querySelector("#surface").dataset.view'), 'split')
  assert.equal(await menuHidden(), true)
  await hotkey()
  assert.equal(await menuHidden(), true)
  await key(page, 'k', 'KeyK', 75, 2)
  await hotkey()
  assert.equal(await page.evaluate('document.activeElement.id'), 'palette-search')
  assert.equal(await menuHidden(), true)
  await page.key('Escape')
  await page.clickLabel('Solve')
  await hotkey()
  assert.equal(await menuHidden(), true)
  return 'Graph and Split modal priority; Tab, Shift+Tab, outside click, collapse and view changes'
}

const waitForFrame = page => page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))')

async function gripPoints(page, number, targetNumber) {
  return page.evaluate(`(() => {
    const grip = document.querySelector('.row[data-number="${number}"] .row-reorder')
    grip.scrollIntoView({ block: 'nearest' })
    const g = grip.getBoundingClientRect()
    const t = document.querySelector('.row[data-number="${targetNumber}"]').getBoundingClientRect()
    const rail = document.querySelector('#rail')
    const box = rail.getBoundingClientRect()
    const header = rail.querySelector('.rail-head').getBoundingClientRect()
    return [g.x + g.width / 2, g.y + g.height / 2, t.top + t.height * .8, box.right + 25, (header.top + header.bottom) / 2]
  })()`)
}

function mouse(page, type, x, y, button = 'left') {
  return page.s.send('Input.dispatchMouseEvent', {
    type, x, y, button, buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2, clickCount: 1,
  })
}

async function safeRail(page) {
  await waitForFrame(page)
  assert.equal(await page.evaluate('document.querySelectorAll(".row-moving, .drop-before, .drop-after").length'), 0)
}

async function testPointerCancellation(page) {
  await graph(page)
  await add(page, 'note')
  const before = await rows(page)
  const [x, y, otherY, outsideX, headerY] = await gripPoints(page, 1, 3)
  await page.evaluate(`document.querySelector('#rows').addEventListener('pointerdown', event => {
    if (event.target.closest('.row-reorder') && event.isPrimary && event.button === 0) window.__qt213PointerId = event.pointerId
  }, true)`)
  const start = async () => {
    await mouse(page, 'mousePressed', x, y)
    await mouse(page, 'mouseMoved', x, otherY)
    assert.equal(await page.evaluate('document.querySelectorAll(".row-moving").length'), 1)
  }
  const verify = async () => {
    await safeRail(page)
    assert.deepEqual(await rows(page), before)
  }

  await mouse(page, 'mousePressed', x, y, 'right')
  await mouse(page, 'mouseMoved', x, otherY, 'right')
  await mouse(page, 'mouseReleased', x, otherY, 'right')
  await verify()
  await page.key('Escape')
  await mouse(page, 'mousePressed', x, y)
  await mouse(page, 'mouseMoved', x, y + 2)
  await mouse(page, 'mouseReleased', x, y + 2)
  await verify()

  await page.evaluate(`(() => {
    const grip = document.querySelector('.row[data-number="1"] .row-reorder')
    grip.setPointerCapture = () => { throw new DOMException('test capture refused', 'NotFoundError') }
  })()`)
  await mouse(page, 'mousePressed', x, y)
  await mouse(page, 'mouseMoved', x, otherY)
  await mouse(page, 'mouseReleased', x, otherY)
  await page.evaluate(`delete document.querySelector('.row[data-number="1"] .row-reorder').setPointerCapture`)
  await verify()
  assert.equal(await page.errorBanner(), '')

  await start()
  await mouse(page, 'mouseMoved', outsideX, otherY)
  await mouse(page, 'mouseReleased', outsideX, otherY)
  await verify()
  await start()
  await mouse(page, 'mouseMoved', x, headerY)
  await mouse(page, 'mouseReleased', x, headerY)
  await verify()
  await start()
  await page.key('Escape')
  await mouse(page, 'mouseReleased', x, otherY)
  await verify()
  await start()
  await page.evaluate('window.dispatchEvent(new Event("blur"))')
  await mouse(page, 'mouseReleased', x, otherY)
  await verify()
  await start()
  await page.evaluate(`(() => {
    const grip = document.querySelector('.row[data-number="1"] .row-reorder')
    grip.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 42, clientX: 0, clientY: 0 }))
    document.querySelector('#rail-toggle').click()
  })()`)
  await mouse(page, 'mouseReleased', x, otherY)
  await verify()
  await click(page, '#rail-open')

  await start()
  await page.evaluate(`(() => {
    const grip = document.querySelector('.row[data-number="1"] .row-reorder')
    const id = window.__qt213PointerId
    if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id)
  })()`)
  await mouse(page, 'mouseMoved', x, otherY - 2)
  await mouse(page, 'mouseReleased', x, otherY)
  await verify()

  await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  try {
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] })
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: otherY, id: 0 }] })
    await page.s.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
    await verify()
  } finally {
    await page.s.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  }

  const belowRows = await page.evaluate(`(() => {
    const r = document.querySelector('#add-row').getBoundingClientRect()
    return r.y + r.height / 2
  })()`)
  await page.drag(x, y, x, belowRows)
  await safeRail(page)
  assert.deepEqual(await rows(page), [before[1], before[2], before[0]])
  return 'right click, threshold, capture refusal/loss, outside/header, Escape, blur, collapse and touch cancellation; successful repeat'
}

async function testEditorTargets(page) {
  await graph(page)
  await add(page, 'note')
  if (await page.evaluate('document.querySelector("#graph-keyboard .keyboard-toggle").getAttribute("aria-expanded") !== "true"')) {
    await click(page, '#graph-keyboard .keyboard-toggle')
  }
  await click(page, '#graph-keyboard [role="tab"][aria-label="Numeric keypad"]')
  const digit = '#graph-keyboard [data-scientific-key="7"]'
  const before = await rows(page)
  await click(page, digit)
  assert.deepEqual(await rows(page), before, 'typed active row must not write into a different expression')
  await click(page, '.row[data-number="3"] .row-reorder')
  await key(page, 'ArrowUp', 'ArrowUp', 38, 1)
  assert.deepEqual(await rows(page), [before[0], before[2], before[1]])
  await click(page, digit)
  assert.deepEqual(await rows(page), [before[0], before[2], before[1]], 'moving a typed row must not retarget Graph keyboard')
  await click(page, '.row[data-number="3"] .del')
  assert.deepEqual(await rows(page), before.slice(0, 2))

  const selector = '#rows .row[data-id="' + before[0].id + '"] .row-input'
  const field = `document.querySelector(${JSON.stringify(selector)})`
  // Deleting the typed row and focusing its surviving neighbor can scroll
  // the first input behind the rail header. Bring the same editor into view
  // before driving native pointer/keyboard input.
  await page.evaluate(`${field}.scrollIntoView({ block: 'center', inline: 'nearest' })`)
  await click(page, selector)
  assert.equal(await page.evaluate(`document.activeElement === ${field}`), true, 'the visible first editor must take focus')
  await page.key('a', 2)
  await page.s.send('Input.insertText', { text: 'x+234+5' })
  await page.waitFor(async () => (await page.evaluate(`${field}.value`)).replace(/\s/g, '') === 'x+234+5',
    3000, 'the edited source must contain the entire token before testing its selection')
  const previousSolve = await page.evaluate('document.querySelector("#solve-input").value')
  const selected = await page.evaluate(`(() => {
    const field = ${field}
    // Select a complete token at supported structured-editor boundaries.
    const start = field.value.indexOf('234')
    field.setSelectionRange(start, start + 3)
    window.__qt213Field = field
    window.__qt213Range = [start, start + 3, field.value]
    return [start, field.value.slice(field.selectionStart, field.selectionEnd)]
  })()`)
  assert.ok(selected[0] >= 0, 'the selected token must exist in the edited source')
  assert.equal(selected[1], '234')
  await waitForFrame(page)
  const [x, y, otherY] = await gripPoints(page, 1, 2)
  await page.drag(x, y, x, otherY)
  const exact = await page.evaluate(`(() => {
    const field = ${field}
    return [field === window.__qt213Field, field.selectionStart, field.selectionEnd, field.value]
  })()`)
  assert.deepEqual(exact, [true, ...await page.evaluate('window.__qt213Range')])
  const moved = await rows(page)
  assert.equal(moved[1].id, before[0].id)
  assert.equal(moved[1].color, before[0].color)
  assert.equal(moved[1].number, before[0].number)
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Move expression 1')
  await click(page, digit)
  const updated = await rows(page)
  assert.equal(updated[1].source.replace(/\s/g, ''), 'x+7+5')
  assert.equal(updated[0].source, before[1].source)
  assert.equal(await page.evaluate('document.querySelector("#solve-input").value'), previousSolve)
  return 'typed item and reordered editor retain independent keypad targeting and native selection'
}

async function testBindingPrecedence(page) {
  await graph(page)
  await page.replaceField('Math input 1', 'a = 1')
  await page.replaceField('Math input 2', 'a = 3')
  await add(page, 'expression')
  await page.replaceField('Math input 3', 'y = a*sin(x)')
  const pixels = async () => {
    await waitForFrame(page)
    return page.evaluate('document.querySelector("#graph-canvas").toDataURL()')
  }
  const before = await pixels()
  await click(page, '.row[data-number="2"] .swatch')
  assert.equal(await pixels(), before, 'visibility of a slider definition should not change the plotted binding')
  await click(page, '.row[data-number="2"] .row-reorder')
  await key(page, 'ArrowUp', 'ArrowUp', 38, 1)
  assert.deepEqual((await rows(page)).map(r => r.number), [2, 1, 3])
  assert.equal(await pixels(), before, 'reordering duplicate definitions must not change the dependent plot')
  await key(page, 'ArrowUp', 'ArrowUp', 38, 1)
  assert.deepEqual((await rows(page)).map(r => r.number), [2, 1, 3])
  await page.replaceField('Math input 2', 'a = 2')
  assert.notEqual(await pixels(), before, 'editing the winning definition must actually update the plot')
  return 'hide/reorder preserves duplicate slider precedence; editing the winner changes the canvas'
}

async function testScrollEdges(page) {
  await graph(page)
  await page.s.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: false })
  try {
    for (const type of ['note', 'table', 'folder', 'image', 'note', 'table', 'folder', 'image']) await add(page, type)
    const before = await rows(page)
    for (const direction of [-1, 1]) {
      const [x, y, edge, scroll] = await page.evaluate(`(() => {
        const rail = document.querySelector('#rail')
        rail.scrollTop = Math.min(rail.scrollHeight - rail.clientHeight - 70, 190)
        const r = rail.getBoundingClientRect()
        const h = rail.querySelector('.rail-head').getBoundingClientRect()
        const grip = [...rail.querySelectorAll('.row-reorder')].find(el => {
          const b = el.getBoundingClientRect()
          return b.top > h.bottom + 12 && b.bottom < r.bottom - 15
        })
        if (!grip) return []
        const g = grip.getBoundingClientRect()
        return [g.x + g.width / 2, g.y + g.height / 2, ${direction} < 0 ? h.bottom + 4 : r.bottom - 4, rail.scrollTop]
      })()`)
      assert(Number.isFinite(x) && Math.abs(y - edge) >= 5, 'no visible grip to test the mobile edge')
      await mouse(page, 'mousePressed', x, y)
      await mouse(page, 'mouseMoved', x, edge)
      await page.waitFor(async () => {
        const next = await page.evaluate('document.querySelector("#rail").scrollTop')
        return direction * (next - scroll) >= 12
      }, 2500, 'rail did not scroll toward the active mobile edge')
      await page.key('Escape')
      const stopped = await page.evaluate('document.querySelector("#rail").scrollTop')
      await new Promise(r => setTimeout(r, 150))
      assert.equal(await page.evaluate('document.querySelector("#rail").scrollTop'), stopped)
      await mouse(page, 'mouseReleased', x, edge)
      await safeRail(page)
      assert.deepEqual(await rows(page), before)
    }
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  return '390px mixed rail scrolls at both edges and stops cleanly after Escape'
}

async function testOwnedPins(page) {
  await graph(page)
  await click(page, '.row[data-number="2"] .swatch')
  const center = await page.evaluate(`(() => {
    const r = document.querySelector('#graph-canvas').getBoundingClientRect()
    return [r.x + r.width/2, r.y + r.height/2]
  })()`)
  await page.clickAt(...center)
  assert.equal(await page.evaluate('document.querySelector("#curve-menu").hidden'), false)
  await click(page, '.row[data-number="1"] .swatch')
  assert.equal(await page.evaluate('document.querySelector("#curve-menu").hidden'), true)
  assert.equal(await page.evaluate('document.querySelectorAll("#legend .legend-item").length'), 0)
  await page.load()
  await page.clickLabel('x^2 - 5x + 6 = 0')
  await page.clickLabel('Graph this')
  const rootTexts = async () => {
    await page.resetPainted()
    await click(page, '#zoom-in')
    await click(page, '#zoom-out')
    await waitForFrame(page)
    const seen = await page.paintedTexts()
    return { two: seen.includes('(2, 0)'), three: seen.includes('(3, 0)') }
  }
  const swatch = '.row[data-number="1"] .swatch'
  assert.deepEqual(await rootTexts(), { two: true, three: true })
  const initial = await rows(page)
  await click(page, swatch)
  assert.deepEqual(await rootTexts(), { two: false, three: false })
  assert.equal(await page.evaluate('document.querySelector("#curve-menu").hidden'), true)
  await click(page, swatch)
  assert.deepEqual(await rootTexts(), { two: true, three: true })
  assert.deepEqual(await rows(page), initial)
  return 'hide removes the curve’s pins and hit menu; show restores pins and row identity'
}

async function testAngleAndPackIntegration(page) {
  await graph(page)
  await add(page, 'table')
  const initial = await rows(page)
  if (await page.evaluate('document.querySelector("#graph-keyboard .keyboard-toggle").getAttribute("aria-expanded") !== "true"')) {
    await click(page, '#graph-keyboard .keyboard-toggle')
  }
  await click(page, '#graph-keyboard [role="tab"][aria-label="Numeric keypad"]')
  await click(page, '#graph-keyboard [data-angle-mode="deg"]')
  assert.equal(await page.evaluate('document.querySelector("#graph-angle-mode").hidden'), false)
  assert.equal(await page.evaluate('document.querySelector("#surface").dataset.angleMode'), 'deg')
  assert.deepEqual(await rows(page), initial)
  await click(page, '#graph-keyboard [data-angle-mode="rad"]')
  assert.equal(await page.evaluate('document.querySelector("#graph-angle-mode").hidden'), true)
  assert.equal(await page.evaluate('document.querySelector("#surface").dataset.angleMode'), 'rad')
  await page.waitFor(() => page.evaluate('window.__quotientPacks.isLoaded("graph2d")'), 3000, 'graph2d pack did not finish loading')
  return 'typed rows survive current Rad/Deg graph invalidation; emitted Graph 2D pack still loads'
}

const numberRow = number => '.row[data-number="' + number + '"]'

function folderTree(page) {
  return page.evaluate(`[...document.querySelectorAll('#rows > .row')].map(row => ({
    number: Number(row.dataset.number), id: Number(row.dataset.id), parent: Number(row.dataset.parentId || 0),
    hidden: row.hidden, kind: row.dataset.type,
  }))`)
}

async function keyboardRowMove(page, number, direction) {
  const codes = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }
  await click(page, numberRow(number) + ' .row-reorder')
  await key(page, direction, direction, codes[direction], 1)
}

async function editRowField(page, selector, value) {
  await click(page, selector)
  await page.key('a', 2)
  await page.s.send('Input.insertText', { text: value })
}

async function testFolderTitle(page) {
  await graph(page)
  await add(page, 'folder')
  await editRowField(page, '.folder-title', '<Angles & roots>')
  const [a, b, folder] = await folderTree(page)
  assert.deepEqual([a.parent, b.parent, folder.parent], [0, 0, 0])
  assert.equal(await page.evaluate('document.querySelector(".folder-count").textContent'), '0 items')
  await keyboardRowMove(page, 2, 'ArrowRight')
  assert.deepEqual((await folderTree(page)).map(row => [row.number, row.parent]), [[1, 0], [3, 0], [2, folder.id]])
  assert.equal(await page.evaluate('document.querySelector(".folder-count").textContent'), '1 item')
  assert.equal(await page.evaluate('document.querySelector(".folder-title").value'), '<Angles & roots>')
  await keyboardRowMove(page, 2, 'ArrowLeft')
  assert.deepEqual((await folderTree(page)).map(row => [row.number, row.parent]), [[1, 0], [3, 0], [2, 0]])
  assert.equal(await page.evaluate('document.querySelector(".folder-count").textContent'), '0 items')
  return 'rename, counted keyboard entry and exit, original row identities'
}

async function dragRowTo(page, fromNumber, targetNumber, fraction) {
  const [x, y, to] = await page.evaluate(`(() => {
    const grip = document.querySelector('${numberRow(fromNumber)} .row-reorder')
    grip.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const a = grip.getBoundingClientRect()
    const b = document.querySelector('${numberRow(targetNumber)}').getBoundingClientRect()
    return [a.x + a.width / 2, a.y + a.height / 2, b.top + b.height * ${fraction}]
  })()`)
  await page.drag(x, y, x, to)
  await safeRail(page)
}

async function testFolderDrag(page) {
  await graph(page)
  await add(page, 'folder')
  await page.replaceField('Math input 1', 'x+234+5')
  await page.evaluate(`(() => {
    const field = document.querySelector('.row[data-number="1"] .row-input')
    const start = field.value.indexOf('234')
    field.setSelectionRange(start, start + 3)
    window.__qt214Selection = [field, start, start + 3]
  })()`)
  await waitForFrame(page)
  const folder = (await folderTree(page)).find(r => r.number === 3)
  await dragRowTo(page, 1, 3, .5)
  assert.deepEqual((await folderTree(page)).map(r => [r.number, r.parent]), [[2, 0], [3, 0], [1, folder.id]])
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Move expression 1')
  await dragRowTo(page, 1, 3, .08)
  assert.deepEqual((await folderTree(page)).map(r => [r.number, r.parent]), [[2, 0], [1, 0], [3, 0]])
  assert.equal(await page.evaluate(`(() => {
    const [field, start, end] = window.__qt214Selection
    return field === document.querySelector('.row[data-number="1"] .row-input') &&
      field.selectionStart === start && field.selectionEnd === end
  })()`), true)
  return 'pointer header entry and edge exit preserve actual input node and native selection'
}

async function graphPixels(page) {
  await waitForFrame(page)
  return page.evaluate('document.querySelector("#graph-canvas").toDataURL()')
}

async function testFolderVisibility(page) {
  await graph(page)
  await add(page, 'folder')
  await keyboardRowMove(page, 2, 'ArrowRight')
  await keyboardRowMove(page, 1, 'ArrowRight')
  const pixels = await graphPixels(page)
  const countLegend = () => page.evaluate('document.querySelectorAll("#legend .legend-item").length')
  assert.equal(await countLegend(), 2)
  await page.clickLabel('Math input 1')
  await page.evaluate('document.querySelector(".folder-collapse").click()')
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Expand folder 3')
  assert.deepEqual((await folderTree(page)).map(r => r.hidden), [false, true, true])
  assert.equal(await countLegend(), 2)
  assert.equal(await graphPixels(page), pixels)
  await click(page, '.folder-collapse')
  await click(page, numberRow(2) + ' .swatch')
  assert.equal(await countLegend(), 1)
  await click(page, numberRow(3) + ' .swatch')
  assert.equal(await countLegend(), 0)
  assert.equal(await page.evaluate('document.querySelector(".folder-count").parentElement.hidden'), false)
  assert.notEqual(await graphPixels(page), pixels)
  assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(numberRow(1) + ' .swatch') + ').getAttribute("aria-description")'), 'Hidden by folder 3')
  await click(page, numberRow(3) + ' .swatch')
  assert.equal(await countLegend(), 1)
  assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(numberRow(1) + ' .swatch') + ').getAttribute("aria-description")'), 'In folder 3')
  const restored = await rows(page)
  assert.deepEqual(restored.map(r => [r.number, r.visible]), [[3, true], [2, false], [1, true]])
  return 'collapse preserves curves; inherited hide restores only individually enabled children'
}

async function testFolderBlocks(page) {
  await graph(page)
  await add(page, 'note')
  await add(page, 'folder')
  await keyboardRowMove(page, 3, 'ArrowRight')
  await keyboardRowMove(page, 4, 'ArrowUp')
  const group = (await folderTree(page)).find(r => r.number === 4)
  assert.deepEqual((await folderTree(page)).map(r => [r.number, r.parent]), [[1, 0], [4, 0], [3, group.id], [2, 0]])
  await add(page, 'folder')
  await dragRowTo(page, 4, 5, .5)
  assert.deepEqual((await folderTree(page)).map(r => [r.number, r.parent]), [[1, 0], [2, 0], [5, 0], [4, 0], [3, group.id]])
  await editRowField(page, '.note-input', 'Keep me')
  await page.evaluate('window.__qt214Note = document.querySelector(".note-input")')
  await click(page, numberRow(4) + ' .folder-collapse')
  await click(page, numberRow(4) + ' .del')
  assert.deepEqual((await folderTree(page)).map(r => [r.number, r.parent, r.hidden]), [[1, 0, false], [2, 0, false], [5, 0, false], [3, 0, false]])
  assert.equal(await page.evaluate('window.__qt214Note === document.querySelector(".note-input") && window.__qt214Note.value === "Keep me"'), true)
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Note 3')
  return 'root folder blocks do not nest; deleting a collapsed folder retains its actual editable child'
}

async function testFolderNotes(page) {
  await graph(page)
  const before = await rows(page)
  await add(page, 'note')
  const text = 'Raw x^2 <b>safe</b>\nInline \\(x^2 + 1\\), then \\(unfinished'
  await editRowField(page, '.note-input', text)
  const preview = await page.evaluate(`(() => {
    const box = document.querySelector('.note-preview')
    return { value: document.querySelector('.note-input').value, text: box.textContent, power: box.querySelector('sup').textContent,
      unsafe: !!box.querySelector('b'), active: document.activeElement.className, curveCount: document.querySelectorAll('#legend .legend-item').length }
  })()`)
  assert.equal(preview.value, text)
  assert.ok(preview.text.includes('Raw x^2 <b>safe</b>\nInline '))
  assert.ok(preview.text.endsWith('then \\(unfinished'))
  assert.equal(preview.power, '2')
  assert.equal(preview.unsafe, false)
  assert.equal(preview.active, 'note-input')
  assert.equal(preview.curveCount, 2)
  assert.deepEqual((await rows(page)).slice(0, 2), before)
  await add(page, 'folder')
  await keyboardRowMove(page, 3, 'ArrowRight')
  await click(page, numberRow(4) + ' .swatch')
  assert.equal(await page.evaluate('document.querySelector(".note-preview").closest(".row-item-preview").hidden'), true)
  await click(page, numberRow(4) + ' .swatch')
  assert.equal(await page.evaluate('document.querySelector(".note-input").value'), text)
  assert.equal(await page.evaluate('document.querySelector(".note-preview").closest(".row-item-preview").hidden'), false)
  return 'local note editing, escaped markup, delimited exponent, no expression/legend mutation'
}

async function testFolderPins(page) {
  await page.load()
  await page.clickLabel('x^2 - 5x + 6 = 0')
  await page.clickLabel('Graph this')
  await add(page, 'folder')
  await keyboardRowMove(page, 1, 'ArrowRight')
  const rootTexts = async () => {
    await page.resetPainted()
    await click(page, '#zoom-in')
    await click(page, '#zoom-out')
    await waitForFrame(page)
    const seen = await page.paintedTexts()
    return [seen.includes('(2, 0)'), seen.includes('(3, 0)')]
  }
  assert.deepEqual(await rootTexts(), [true, true])
  await click(page, numberRow(2) + ' .swatch')
  assert.deepEqual(await rootTexts(), [false, false])
  await click(page, numberRow(2) + ' .swatch')
  assert.deepEqual(await rootTexts(), [true, true])
  return 'inherited hide suppresses drawn pins without erasing their ownership'
}

async function testFolderBinding(page) {
  await graph(page)
  await page.replaceField('Math input 1', 'a = 2')
  await page.replaceField('Math input 2', 'y = a*sin(x)')
  await add(page, 'folder')
  await keyboardRowMove(page, 3, 'ArrowUp')
  await keyboardRowMove(page, 1, 'ArrowRight')
  const pixels = await graphPixels(page)
  await click(page, numberRow(3) + ' .swatch')
  assert.equal(await graphPixels(page), pixels)
  await page.replaceField('Math input 1', 'a = 3')
  assert.notEqual(await graphPixels(page), pixels)
  return 'moving and hiding a slider definition does not change its binding precedence or editability'
}

async function testFolderCancel(page) {
  await graph(page)
  await page.s.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 980, deviceScaleFactor: 1, mobile: false })
  try {
    await add(page, 'folder')
    const expected = await folderTree(page)
    const coords = await page.evaluate(`(() => {
      const rail = document.querySelector('#rail')
      const header = rail.querySelector('.rail-head').getBoundingClientRect()
      const row = document.querySelector('.row[data-number="3"]')
      const grip = document.querySelector('.row[data-number="2"] .row-reorder')
      const a = grip.getBoundingClientRect(), b = row.getBoundingClientRect()
      return [a.left + a.width / 2, a.top + a.height / 2, b.top + b.height / 2, header.bottom, rail.getBoundingClientRect().bottom]
    })()`)
    const [x, y, to, top, bottom] = coords
    assert.ok(y > top && to < bottom && Math.abs(y - to) >= 5)
    await mouse(page, 'mousePressed', x, y)
    await mouse(page, 'mouseMoved', x, to)
    assert.equal(await page.evaluate('document.querySelectorAll(".drop-inside").length'), 1)
    await page.key('Escape')
    await mouse(page, 'mouseReleased', x, to)
    await safeRail(page)
    assert.equal(await page.evaluate('document.querySelectorAll(".drop-inside").length'), 0)
    assert.deepEqual(await folderTree(page), expected)
    assert.equal(await page.evaluate('document.querySelector("#rail").scrollWidth === document.querySelector("#rail").clientWidth'), true)
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  return 'phone-sized rail keeps pointer cancellation and consumes no horizontal space'
}

async function testFolderSession(page) {
  await graph(page)
  await add(page, 'note')
  await editRowField(page, '.note-input', 'Synthetic note for this page')
  await add(page, 'folder')
  await keyboardRowMove(page, 3, 'ArrowRight')
  await click(page, '.folder-collapse')
  await page.clickLabel('Solve')
  await page.clickLabel('Graph')
  assert.deepEqual((await folderTree(page)).map(r => [r.kind, r.hidden]), [
    ['expression', false], ['expression', false], ['folder', false], ['note', true],
  ])
  await click(page, '.folder-collapse')
  assert.equal(await page.evaluate('document.querySelector(".note-input").value'), 'Synthetic note for this page')
  await graph(page)
  assert.deepEqual((await folderTree(page)).map(r => r.kind), ['expression', 'expression'])
  return 'same-page view switching preserves membership and text; a fresh page starts with its default rows'
}

async function testFolderShortDrag(page) {
  await graph(page)
  await add(page, 'folder')
  await keyboardRowMove(page, 2, 'ArrowRight')
  const simulate = async () => {
    const expected = await folderTree(page)
    assert.notEqual(expected.find(r => r.number === 2).parent, 0)
    const [x, y, bottom] = await page.evaluate(`(() => {
      const row = document.querySelector('.row[data-number="2"]')
      const grip = row.querySelector('.row-reorder')
      grip.scrollIntoView({ block: 'center' })
      const rect = grip.getBoundingClientRect()
      return [rect.left + rect.width / 2, rect.top + rect.height / 2, row.getBoundingClientRect().bottom]
    })()`)
    assert.ok(y + 6 < bottom)
    await mouse(page, 'mousePressed', x, y)
    await mouse(page, 'mouseMoved', x, y + 6)
    assert.equal(await page.evaluate('document.querySelectorAll(".row-moving").length'), 1)
    assert.equal(await page.evaluate('document.querySelectorAll(".drop-before, .drop-after, .drop-inside").length'), 0)
    await mouse(page, 'mouseReleased', x, y + 6)
    await safeRail(page)
    assert.deepEqual(await folderTree(page), expected)
  }
  await simulate()
  await add(page, 'expression')
  await simulate()
  return 'native 6px drag inside the child stays in its folder, at the rail end and before another root row'
}

async function testCollapsedCurveKeyboard(page) {
  await graph(page)
  await add(page, 'folder')
  await keyboardRowMove(page, 3, 'ArrowUp')
  await keyboardRowMove(page, 1, 'ArrowRight')
  await click(page, numberRow(2) + ' .swatch')
  await click(page, '.folder-collapse')
  const before = await rows(page)
  const solve = await page.evaluate('document.querySelector("#solve-input").value')
  assert.equal(await page.evaluate('document.querySelectorAll("#legend .legend-item").length'), 1)
  const center = await page.evaluate(`(() => {
    const r = document.querySelector('#graph-canvas').getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  })()`)
  await page.clickAt(...center)
  assert.equal(await page.evaluate('document.querySelector("#curve-menu").hidden'), false)
  const owner = before.find(row => row.number === 1)
  assert.equal(await page.evaluate('Number(document.querySelector("#curve-menu").dataset.id)'), owner.id)
  assert.equal(await page.evaluate('document.querySelector("#rows .row.active").dataset.number'), '3')
  if (await page.evaluate('document.querySelector("#graph-keyboard .keyboard-toggle").getAttribute("aria-expanded") !== "true"')) {
    await click(page, '#graph-keyboard .keyboard-toggle')
  }
  await click(page, '#graph-keyboard [role="tab"][aria-label="Numeric keypad"]')
  await click(page, '#graph-keyboard [data-scientific-key="7"]')
  assert.deepEqual(await rows(page), before)
  assert.equal(await page.evaluate('document.querySelector("#solve-input").value'), solve)
  await click(page, '.folder-collapse')
  await page.clickLabel('Math input 1')
  assert.equal(await page.evaluate('document.activeElement.getAttribute("aria-label")'), 'Math input 1')
  return 'clicked curve stays selected, collapsed editor and unrelated inputs remain untouched'
}

async function testFolderBands(page) {
  await page.load()
  await page.replaceField('Math input', 'x^2 - 4 < 0')
  await page.key('Enter')
  await page.waitFor(async () => Boolean(await page.find('Graph this')), 5000, 'inequality was not graphable')
  await page.evaluate(`(() => {
    const fill = CanvasRenderingContext2D.prototype.fillRect
    window.__qt214BandPaints = 0
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, width, height) {
      if (this.canvas.id === 'graph-canvas' && Math.abs(this.globalAlpha - .12) < .0001 && width > 0 && height > 0) {
        window.__qt214BandPaints++
      }
      return fill.call(this, x, y, width, height)
    }
  })()`)
  await page.clickLabel('Graph this')
  const owners = await rows(page)
  assert.ok(owners.length > 0 && owners.every(row => row.type === 'expression'))
  const folderNumber = owners.length + 1
  await add(page, 'folder')
  for (const row of owners) await dragRowTo(page, row.number, folderNumber, .5)
  await add(page, 'expression')
  await page.replaceField('Math input ' + (folderNumber + 1), 'y = 1')
  const painted = async () => {
    await waitForFrame(page)
    await page.evaluate('window.__qt214BandPaints = 0')
    await click(page, '#zoom-in')
    await click(page, '#zoom-out')
    await waitForFrame(page)
    return await page.evaluate('window.__qt214BandPaints') > 0
  }
  assert.equal(await painted(), true, 'the original inequality band must be drawn before hiding')
  await click(page, numberRow(folderNumber) + ' .swatch')
  assert.equal(await page.evaluate('document.querySelectorAll("#legend .legend-item").length'), 1)
  assert.equal(await painted(), false, 'hidden owners must not leave their shading on an unrelated curve')
  await click(page, numberRow(folderNumber) + ' .swatch')
  assert.equal(await painted(), true, 'show restores the original band')
  return 'the inequality solution band follows its owners, not another visible curve'
}

export const graphRailScenarios = [
  ['QT-213 Add Item creates every rail item type', testKinds],
  ['QT-213 Add Item supports keyboard shortcuts and dismissal', testShortcuts],
  ['QT-213 item visibility preserves row identity and contents', testVisibility],
  ['QT-213 pointer and keyboard reorder existing graph rows', testReorder],
  ['QT-213 mobile list and Add Item stay within the rail', testNarrow],
  ['QT-213 Add Item respects modal focus and hidden rail states', testMenuIsolation],
  ['QT-213 pointer reordering cleans up cancelled and invalid drags', testPointerCancellation],
  ['QT-213 math selection stays with an expression, not a typed item', testEditorTargets],
  ['QT-213 reordering and hiding do not change duplicate slider precedence', testBindingPrecedence],
  ['QT-213 mixed mobile rows cancel auto-scroll at both edges', testScrollEdges],
  ['QT-213 hidden graph rows hide their plot pins without losing them', testOwnedPins],
  ['QT-213 typed rows preserve angle settings and the graph pack', testAngleAndPackIntegration],
  ["QT-214 folder title and counts follow keyboard membership", testFolderTitle],
  ["QT-214 pointer enters and exits a folder with the same editor node", testFolderDrag],
  ["QT-214 collapse only changes rail projection; hidden folders preserve child toggles", testFolderVisibility],
  ["QT-214 folder blocks move together and deletion retains their children", testFolderBlocks],
  ["QT-214 notes escape markup and typeset explicit inline math without plotting", testFolderNotes],
  ["QT-214 folder hide removes owned plot pins and restores them on show", testFolderPins],
  ["QT-214 folder-hidden slider definitions still bind external curves", testFolderBinding],
  ["QT-214 mobile folder-target cancellation clears the inside marker", testFolderCancel],
  ['QT-214 folders and notes stay in memory during a workspace session', testFolderSession],
  ['QT-214 short in-row drag does not leave a folder', testFolderShortDrag],
  ['QT-214 clicking a collapsed curve does not activate its hidden editor', testCollapsedCurveKeyboard],
  ['QT-214 folder hiding suppresses and restores owned inequality shading', testFolderBands],
].map(([name, fn]) => ({ name, fn }))

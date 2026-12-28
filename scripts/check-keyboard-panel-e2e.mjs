// Browser checks for QT-136. The regular E2E suite passes the production page.
import assert from 'node:assert/strict'

const labels = [
  'Basic', 'Lowercase Greek', 'Uppercase Greek', 'sin cos', 'Operators',
  'Logic and sets', 'Calculus', 'Matrix', 'Numeric keypad',
]

function inDock(page, id, expression) {
  return page.evaluate(`((dock) => ${expression})(document.getElementById(${JSON.stringify(id)}))`)
}

async function selected(page, id) {
  return inDock(page, id, "dock.querySelector('[role=tab][aria-selected=true]').getAttribute('aria-label')")
}

async function expanded(page, id) {
  const result = await inDock(page, id, `({
    value: dock.querySelector('.keyboard-toggle').getAttribute('aria-expanded'),
    hidden: dock.querySelector('.keyboard-panel').hidden
  })`)
  assert.equal(result.hidden, result.value === 'false', 'disclosure disagrees with its controlled panel')
  return !result.hidden
}

async function dockClick(page, id, selector) {
  const pos = await inDock(page, id, `(() => {
    const el = dock.querySelector(${JSON.stringify(selector)})
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const r = el.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  })()`)
  await page.clickAt(...pos)
}

async function toggle(page, id, open) {
  if ((await expanded(page, id)) !== open) await dockClick(page, id, '.keyboard-toggle')
  assert.equal(await expanded(page, id), open)
}

const solveId = 'solve-keyboard'
const graphId = 'graph-keyboard'

async function testTabs(page) {
  assert.equal(await expanded(page, solveId), false)
  await toggle(page, solveId, true)
  const pairs = await inDock(page, solveId, `[...dock.querySelectorAll('[role=tab]')].map(tab => {
    const panel = document.getElementById(tab.getAttribute('aria-controls'))
    return {
      label: tab.getAttribute('aria-label'), panelRole: panel.getAttribute('role'),
      paired: panel.getAttribute('aria-labelledby') === tab.id,
      tabIndex: tab.tabIndex, hidden: panel.hidden,
    }
  })`)
  assert.deepEqual(pairs.map(p => p.label), labels)
  assert.ok(pairs.every(p => p.paired && p.panelRole === 'tabpanel'))
  assert.deepEqual(pairs.filter(p => !p.hidden || p.tabIndex === 0).map(p => p.label), ['Basic'])
  const regions = await inDock(page, solveId, `[...dock.querySelector('.keyboard-panel').children]
    .filter(child => child.hasAttribute('data-keyboard-region'))
    .map(child => child.dataset.keyboardRegion)`)
  assert.deepEqual(regions, ['top', 'bottom'])
  await dockClick(page, solveId, '[aria-label="Matrix"]')
  assert.equal(await selected(page, solveId), 'Matrix')
  await dockClick(page, solveId, '[aria-label="Basic"]')
  await toggle(page, solveId, false)
  return '9 linked groups, 2 pinned regions, no chemistry tab'
}

async function testNavigation(page) {
  await toggle(page, solveId, true)
  await dockClick(page, solveId, '[aria-label="Basic"]')
  for (const [key, target] of [
    ['ArrowLeft', 'Numeric keypad'],
    ['ArrowRight', 'Basic'],
    ['ArrowRight', 'Lowercase Greek'],
    ['End', 'Numeric keypad'],
    ['Home', 'Basic'],
  ]) {
    await page.key(key)
    assert.equal(await selected(page, solveId), target)
    assert.equal(await page.evaluate("document.activeElement.getAttribute('aria-label')"), target, 'focus did not follow tab selection')
  }
  await page.key('Escape')
  assert.equal(await expanded(page, solveId), false)
  assert.equal(await inDock(page, solveId, "document.activeElement === dock.querySelector('.keyboard-toggle')"), true)
  return 'wrap, Home, End, and Escape focus restoration'
}

async function testPersistence(page) {
  await toggle(page, solveId, true)
  await dockClick(page, solveId, '[aria-label="Calculus"]')
  await page.clickLabel('Graph')
  assert.equal(await expanded(page, graphId), false)
  await toggle(page, graphId, true)
  await dockClick(page, graphId, '[aria-label="Operators"]')
  await page.clickLabel('Solve')
  assert.equal(await expanded(page, solveId), true)
  assert.equal(await selected(page, solveId), 'Calculus')

  await page.load()
  assert.equal(await expanded(page, solveId), true)
  assert.equal(await selected(page, solveId), 'Calculus')
  await page.clickLabel('Graph')
  assert.equal(await expanded(page, graphId), true)
  assert.equal(await selected(page, graphId), 'Operators')

  await dockClick(page, graphId, '[aria-label="Basic"]')
  await toggle(page, graphId, false)
  await page.clickLabel('Solve')
  await dockClick(page, solveId, '[aria-label="Basic"]')
  await toggle(page, solveId, false)
  await page.load()
  assert.equal(await expanded(page, solveId), false)
  return 'independent workspace storage; expanded and collapsed survive reload'
}

async function testResultFlow(page) {
  await page.clickLabel('Solve now')
  await page.waitFor(() => page.evaluate("document.querySelector('#solve-output .answer') !== null"),
    5000, 'test problem did not render an answer')
  await toggle(page, solveId, true)
  const flow = await page.evaluate(`(() => {
    const panel = document.querySelector('#solve-keyboard .keyboard-panel')
    const answer = document.querySelector('#solve-output .answer')
    const panelEnd = panel.getBoundingClientRect().bottom
    const answerStart = answer.getBoundingClientRect().top
    answer.scrollIntoView({ block: 'nearest' })
    const rect = answer.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return { separated: answerStart >= panelEnd, reachable: answer.contains(hit) }
  })()`)
  assert.deepEqual(flow, { separated: true, reachable: true })
  await toggle(page, solveId, false)
  return 'opening the keyboard pushes the answer down without covering it'
}

async function testMobileGraph(page) {
  await page.s.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  })
  try {
    await page.waitFor(() => page.evaluate('innerWidth === 390'), 3000, 'mobile width was not applied')
    await page.clickLabel('Graph')
    const graphSize = () => page.evaluate(`(() => {
      const r = document.querySelector('#plane').getBoundingClientRect()
      return [r.x, r.y, r.width, r.height]
    })()`)
    const before = await graphSize()
    await toggle(page, graphId, true)
    await dockClick(page, graphId, '[aria-label="Numeric keypad"]')
    assert.equal(await selected(page, graphId), 'Numeric keypad')
    const geometry = await inDock(page, graphId, `(() => {
      const panel = dock.querySelector('.keyboard-panel').getBoundingClientRect()
      const rail = document.querySelector('#rail').getBoundingClientRect()
      const tabs = [...dock.querySelectorAll('[role=tab]')].map(t => t.getBoundingClientRect())
      return {
        fits: panel.right <= rail.right && panel.left >= rail.left,
        wraps: new Set(tabs.map(t => t.y)).size > 1,
        reachableSizes: tabs.every(t => t.width >= 44 && t.height >= 44),
      }
    })()`)
    assert.deepEqual(geometry, { fits: true, wraps: true, reachableSizes: true })
    assert.deepEqual(await graphSize(), before, 'keyboard changed the graph canvas layout')
    await dockClick(page, graphId, '[aria-label="Basic"]')
    await toggle(page, graphId, false)
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  await page.clickLabel('Solve')
  return '390px layout wraps nine tabs without overlapping the graph'
}

export const keyboardScenarios = [
  { name: 'QT-136 Solve keyboard lists nine linked math groups', fn: testTabs },
  { name: 'QT-136 keyboard-only tab navigation and focus return', fn: testNavigation },
  { name: 'QT-136 remembers workspace disclosure and selection', fn: testPersistence },
  { name: 'QT-136 keyboard does not cover a rendered answer', fn: testResultFlow },
  { name: 'QT-136 mobile rail wraps without shrinking the graph', fn: testMobileGraph },
]

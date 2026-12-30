// QT-137 drives real pointer/keyboard input through the production web surface.
import assert from 'node:assert/strict'

const solve = { dock: '#solve-keyboard', input: '#solve-input' }
const graph = { dock: '#graph-keyboard', input: '#rows .row:nth-child(2) input.row-input' }

async function position(page, selector) {
  const pos = await page.evaluate("(() => { const el = document.querySelector(" + JSON.stringify(selector) +
    "); if (!el || !el.getClientRects().length) return null; el.scrollIntoView({block:'nearest',inline:'nearest'});" +
    "const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()")
  assert.ok(pos, 'visible control missing: ' + selector)
  return pos
}

async function click(page, selector) {
  await page.clickAt(...await position(page, selector))
}

async function reveal(page, { dock }) {
  const hidden = await page.evaluate("document.querySelector(" + JSON.stringify(dock + ' .keyboard-panel') + ").hidden")
  if (hidden) await click(page, dock + ' .keyboard-toggle')
}

async function setSource(page, { input }, value = '') {
  await page.evaluate("(() => { const el = document.querySelector(" + JSON.stringify(input) +
    "); el.value = " + JSON.stringify(value) + "; el.focus(); el.setSelectionRange(el.value.length, el.value.length);" +
    " el.dispatchEvent(new Event('input', {bubbles:true})); return true })()")
}

function editState(page, { input }) {
  return page.evaluate("(() => { const el = document.querySelector(" + JSON.stringify(input) +
    "); const caret = el.closest('.mq-host').querySelector('.mq-caret'); return {" +
    " source: el.value, path: caret?.closest('.mq-row').dataset.path ?? null," +
    " focused: document.activeElement === el } })()")
}

function keyButton({ dock }, id) {
  return dock + ' [data-keyboard-template="' + id + '"]'
}

async function checkInsert(page, surface, { id, empty, slot, fill, full }) {
  await setSource(page, surface)
  await click(page, keyButton(surface, id))
  assert.deepEqual(await editState(page, surface), {
    source: empty, path: slot ? '0.' + slot : '', focused: true,
  }, id + ' first empty slot')
  for (const [i, text] of fill.entries()) {
    if (i) await page.key('Tab')
    await page.s.send('Input.insertText', { text })
  }
  assert.equal((await editState(page, surface)).source, full, id + ' serialized source')
}

async function solveKeys(page, cases) {
  await page.clickLabel('Solve')
  await reveal(page, solve)
  for (const test of cases) await checkInsert(page, solve, test)
}

const square = { id: 'square', empty: '^2', slot: 'base', fill: ['3'], full: '3^2' }

const power = { id: 'power', empty: '^', slot: 'base', fill: ['2', '5'], full: '2^5' }
const roots = [
  { id: 'sqrt', empty: 'sqrt()', slot: 'radicand', fill: ['9'], full: 'sqrt(9)' },
  { id: 'nthroot', empty: 'nthroot(, )', slot: 'index', fill: ['3', '8'], full: 'nthroot(3, 8)' },
]
const ratios = [
  { id: 'fraction', empty: '/', slot: 'numerator', fill: ['1', '2'], full: '1/2' },
  { id: 'logbase', empty: 'log(, )', slot: 'base', fill: ['2', '8'], full: 'log(8, 2)' },
]
const constants = [
  { id: 'pi', empty: 'pi', fill: [], full: 'pi' },
  { id: 'theta', empty: 'theta', fill: [], full: 'theta' },
  { id: 'infinity', empty: 'inf', fill: [], full: 'inf' },
]
const calculus = [
  { id: 'integral', empty: 'int(, )', slot: 'body', fill: ['x', 'x'], full: 'int(x, x)' },
  { id: 'ddx', empty: 'diff(, x)', slot: 'body', fill: ['x'], full: 'diff(x, x)' },
]


export const pinnedTemplateScenarios = [
  {
    name: 'QT-137 bracketed editor calls stay intact when a pinned power is inserted',
    async fn(page) {
      await page.clickLabel('Solve')
      await reveal(page, solve)
      await setSource(page, solve, 'sin[x]')
      await click(page, keyButton(solve, 'square'))
      assert.deepEqual(await editState(page, solve), { source: '(sin[x])^2', path: '', focused: true })

      await page.clickLabel('Graph')
      await reveal(page, graph)
      await setSource(page, graph, 'cos[sin(x)]!')
      await click(page, keyButton(graph, 'power'))
      assert.deepEqual(await editState(page, graph), { source: '(cos[sin(x)]!)^', path: '0.upper', focused: true })
      await page.s.send('Input.insertText', { text: '4' })
      assert.equal((await editState(page, graph)).source, '(cos[sin(x)]!)^4')
      await page.clickLabel('Solve')
      return 'editor source preserves bracket spelling, call heads, nested arguments and postfix marks'
    },
  },
  {
    name: 'QT-137 Backspace cancels a new power without losing the preceding expression',
    async fn(page) {
      for (const [view, surface, initial, key, restored, continued] of [
        ['Solve', solve, 'x+', 'square', 'x + ', 'x + 4'],
        ['Graph', graph, 'y =', 'square', 'y = ', 'y = 4'],
        ['Solve', solve, 'sin(x)', 'power', 'sin(x)', null],
        ['Graph', graph, 'x!', 'power', 'x!', null],
      ]) {
        await page.clickLabel(view)
        await reveal(page, surface)
        await setSource(page, surface, initial)
        await click(page, keyButton(surface, key))
        await page.key('Backspace')
        assert.deepEqual(await editState(page, surface), { source: restored, path: '', focused: true }, initial)
        if (continued) {
          await page.s.send('Input.insertText', { text: '4' })
          assert.equal((await editState(page, surface)).source, continued)
        }
      }
      await page.clickLabel('Solve')
      return 'default 2 cancels with the blank square; calls and factorials survive deleting an empty exponent'
    },
  },
  {
    name: 'QT-137 powers after an unfinished operator keep it outside a fresh base',
    async fn(page) {
      for (const [view, surface, initial, key, draft, typed] of [
        ['Solve', solve, 'x+', 'square', 'x + ^2', 'x + 3^2'],
        ['Solve', solve, 'x*', 'power', 'x * ^', 'x * 3^4'],
        ['Graph', graph, 'y =', 'square', 'y = ^2', 'y = 3^2'],
        ['Graph', graph, 'y >=', 'power', 'y >= ^', 'y >= 3^4'],
      ]) {
        await page.clickLabel(view)
        await reveal(page, surface)
        await setSource(page, surface, initial)
        await click(page, keyButton(surface, key))
        assert.deepEqual(await editState(page, surface), { source: draft, path: '2.base', focused: true }, initial)
        await page.s.send('Input.insertText', { text: '3' })
        if (key === 'power') {
          await page.key('Tab')
          await page.s.send('Input.insertText', { text: '4' })
        }
        assert.equal((await editState(page, surface)).source, typed, initial)
      }
      await page.clickLabel('Solve')
      return 'addition, multiplication, equality and comparison stay outside the inserted power'
    },
  },
  {
    name: 'QT-137 powers preserve postfix factorials and function-call bases',
    async fn(page) {
      for (const [view, surface, initial, key, source, path] of [
        ['Solve', solve, 'x!', 'square', '(x!)^2', ''],
        ['Solve', solve, 'sin(x)', 'power', '(sin(x))^', '0.upper'],
        ['Graph', graph, 'x!!', 'power', '(x!!)^', '0.upper'],
        ['Graph', graph, 'cos(x)!', 'square', '(cos(x)!)^2', ''],
      ]) {
        await page.clickLabel(view)
        await reveal(page, surface)
        await setSource(page, surface, initial)
        await click(page, keyButton(surface, key))
        assert.deepEqual(await editState(page, surface), { source, path, focused: true }, initial)
        if (key === 'power') {
          await page.s.send('Input.insertText', { text: '4' })
          assert.equal((await editState(page, surface)).source, source + '4', initial)
        }
      }
      await page.clickLabel('Solve')
      return 'single and repeated postfix marks and function calls remain complete operands'
    },
  },
  {
    name: 'QT-137 deleting the active Graph row retargets the next virtual key',
    async fn(page) {
      await page.clickLabel('Graph')
      await reveal(page, graph)
      const first = { ...graph, input: '#rows .row:first-child input.row-input' }
      await setSource(page, first)
      await setSource(page, graph, 'x')
      await click(page, '#rows .row:nth-child(2) .del')
      assert.equal(await page.evaluate("document.querySelectorAll('#rows input.row-input').length"), 1)
      await click(page, keyButton(graph, 'pi'))
      assert.deepEqual(await editState(page, first), { source: 'pi', path: '', focused: true })
      await page.load()
      return 'template resolves the surviving DOM editor after a row redraw'
    },
  },
  {
    name: 'QT-137 pinned templates stay ordered and visible across all nine groups',
    async fn(page) {
      await page.clickLabel('Solve')
      await reveal(page, solve)
      const expected = [
        ['square', 'Square'], ['power', 'Power'], ['sqrt', 'Square root'],
        ['nthroot', 'Nth root'], ['fraction', 'Fraction'], ['logbase', 'Log with base'],
        ['pi', 'Pi'], ['theta', 'Theta'], ['infinity', 'Infinity'],
        ['integral', 'Integral'], ['ddx', 'Derivative d/dx'],
      ]
      const keys = () => page.evaluate(`[...document.querySelectorAll('#solve-keyboard [data-keyboard-template]')].map(key =>
        [key.dataset.keyboardTemplate, key.getAttribute('aria-label'), key.type, !!key.getClientRects().length])`)
      const tabIds = await page.evaluate("[...document.querySelectorAll('#solve-keyboard [role=tab]')].map(tab => tab.id)")
      assert.equal(tabIds.length, 9)
      for (const id of tabIds) {
        await click(page, '#' + id)
        assert.deepEqual(await keys(), expected.map(([id, label]) => [id, label, 'button', true]))
      }
      await click(page, '#' + tabIds[0])
      return '11 named controls remain visible and in approved order on each of nine tabs'
    },
  },
  {
    name: 'QT-137 touch keys scroll and remain usable in the 390px graph rail',
    async fn(page) {
      await page.s.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
      })
      try {
        await page.waitFor(() => page.evaluate('innerWidth === 390'), 3000, 'mobile width did not apply')
        await page.clickLabel('Graph')
        await reveal(page, graph)
        const geometry = await page.evaluate(`(() => {
          const group = document.querySelector('#graph-keyboard [data-keyboard-region=top]')
          const frame = group.getBoundingClientRect()
          const keys = [...group.querySelectorAll('button')].map(button => button.getBoundingClientRect())
          group.scrollLeft = group.scrollWidth
          const last = group.querySelector('button:last-child').getBoundingClientRect()
          const end = last.left >= frame.left && last.right <= frame.right + 0.5
          group.scrollLeft = 0
          return { count: keys.length, rows: new Set(keys.map(key => key.y)).size,
            fits: end && frame.right <= innerWidth && keys.every(key => key.width >= 44 && key.height >= 44) }
        })()`)
        assert.equal(geometry.count, 11)
        assert.ok(geometry.rows === 1 && geometry.fits)
        await setSource(page, graph)
        const [x, y] = await position(page, keyButton(graph, 'pi'))
        await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        await page.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await page.waitFor(async () => (await editState(page, graph)).source === 'pi', 3000, 'touch did not insert pi')
      } finally {
        await page.s.send('Emulation.clearDeviceMetricsOverride')
      }
      await page.clickLabel('Solve')
      return 'all 11 touch targets scroll inside the rail; a real tap inserts pi'
    },
  },
  {
    name: 'QT-137 one template click is one undoable editor change',
    async fn(page) {
      await page.clickLabel('Solve')
      await reveal(page, solve)
      await setSource(page, solve, 'x')
      await page.evaluate("(() => { const el = document.querySelector('#solve-input'); el.dataset.testNotifies = '0'; el.addEventListener('input', () => { el.dataset.testNotifies = String(+el.dataset.testNotifies + 1) }); return true })()")
      const notices = () => page.evaluate("+document.querySelector('#solve-input').dataset.testNotifies")
      await click(page, keyButton(solve, 'square'))
      assert.deepEqual(await editState(page, solve), { source: 'x^2', path: '', focused: true })
      assert.equal(await notices(), 1, 'one click emitted an unexpected number of input events')
      await page.key('z', 2)
      assert.equal((await editState(page, solve)).source, 'x')
      await page.key('z', 10)
      assert.equal((await editState(page, solve)).source, 'x^2')
      assert.equal(await notices(), 3, 'undo and redo should each notify exactly once')
      return 'insert and undo/redo each emit exactly one source change'
    },
  },
  {
    name: 'QT-137 real Enter and Space activate buttons without submitting Solve',
    async fn(page) {
      await page.clickLabel('Solve')
      await reveal(page, solve)
      await setSource(page, solve)
      await page.evaluate("document.querySelector('#solve-form').addEventListener('submit', () => { document.body.dataset.testSubmitted = 'yes' }); delete document.body.dataset.testSubmitted")
      await page.evaluate('document.querySelector(' + JSON.stringify(keyButton(solve, 'pi')) + ').focus()')
      assert.equal(await page.evaluate('document.activeElement.dataset.keyboardTemplate'), 'pi')
      const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
      await page.s.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', unmodifiedText: '\r', ...enter })
      await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
      assert.deepEqual(await editState(page, solve), { source: 'pi', path: '', focused: true })
      await setSource(page, solve)
      await page.evaluate('document.querySelector(' + JSON.stringify(keyButton(solve, 'theta')) + ').focus()')
      const space = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 }
      await page.s.send('Input.dispatchKeyEvent', { type: 'keyDown', text: ' ', unmodifiedText: ' ', ...space })
      await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...space })
      assert.deepEqual(await editState(page, solve), { source: 'theta', path: '', focused: true })
      assert.equal(await page.evaluate("document.body.dataset.testSubmitted || 'no'"), 'no')
      return 'both native button activations transfer focus to the editor without submit'
    },
  },
  {
    name: 'QT-137 pointer presses preserve a live selection until insertion',
    async fn(page) {
      await page.clickLabel('Solve')
      await reveal(page, solve)
      await setSource(page, solve, 'x+1')
      await page.key('a', 2)
      const [x, y] = await position(page, keyButton(solve, 'power'))
      await page.s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
      assert.equal((await editState(page, solve)).focused, true, 'press blurred the selected editor')
      await page.s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
      assert.deepEqual(await editState(page, solve), { source: '(x + 1)^', path: '0.upper', focused: true })
      return 'selected expression becomes the power base without an intermediate blur'
    },
  },
  {
    name: 'QT-137 all eleven pinned keys target the focused graph expression',
    async fn(page) {
      await page.clickLabel('Graph')
      await reveal(page, graph)
      const firstSelector = '#rows .row:first-child input.row-input'
      const first = await page.evaluate("document.querySelector(" + JSON.stringify(firstSelector) + ").value")
      const solveBefore = (await editState(page, solve)).source
      for (const test of [square, power, ...roots, ...ratios, ...constants, ...calculus]) await checkInsert(page, graph, test)
      assert.equal(await page.evaluate("document.querySelector(" + JSON.stringify(firstSelector) + ").value"), first)
      assert.equal((await editState(page, solve)).source, solveBefore)
      await page.clickLabel('Solve')
      return '11 real graph clicks and matched source strings; neighbor and Solve unchanged'
    },
  },
  {
    name: 'QT-137 calculus buttons place the caret in the expression body',
    async fn(page) {
      await solveKeys(page, calculus)
      return 'integral and derivative preserve their explicit variables in source'
    },
  },
  {
    name: 'QT-137 three styled symbols serialize as single engine tokens',
    async fn(page) {
      await solveKeys(page, constants)
      const tokens = await page.evaluate("[...document.querySelectorAll('#solve-form .mq-tok')].map(el => el.textContent)")
      assert.deepEqual(tokens, ['∞'])
      return 'pi, theta, inf use parser spellings; infinity renders as one glyph'
    },
  },
  {
    name: 'QT-137 fraction and log-base retain their mathematical argument order',
    async fn(page) {
      await solveKeys(page, ratios)
      return 'numerator to denominator, and displayed log base before argument'
    },
  },
  {
    name: 'QT-137 both radical buttons focus and serialize their slots',
    async fn(page) {
      await solveKeys(page, roots)
      return 'square root starts in its body; nth root starts at its index'
    },
  },
  {
    name: 'QT-137 a pinned power supports base and exponent navigation',
    async fn(page) {
      await solveKeys(page, [power])
      await setSource(page, solve, 'x')
      await click(page, keyButton(solve, 'power'))
      assert.deepEqual(await editState(page, solve), { source: 'x^', path: '0.upper', focused: true })
      await page.s.send('Input.insertText', { text: '4' })
      assert.equal((await editState(page, solve)).source, 'x^4')
      return 'Tab fills a blank power; an existing base lands directly in the exponent'
    },
  },
  {
    name: 'QT-137 a pinned square focuses and fills the first Solve slot',
    async fn(page) {
      await solveKeys(page, [square])
      return 'real click and typing produce 3^2'
    },
  },
]

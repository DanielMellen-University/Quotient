// QT-140: real pointer/keyboard inputs drive the shared editor and docks.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'

const solve = { view: 'Solve', dock: '#solve-keyboard', input: '#solve-input' }
const graph = { view: 'Graph', dock: '#graph-keyboard', input: '#rows .row:nth-child(2) input.row-input' }
const lower = {
  tab: 'greek-lower',
  ids: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' '),
  glyphs: [...'αβγδεζηθικλμνξοπρστυφχψω'],
}

const upper = {
  tab: 'greek-upper',
  ids: 'A B Gamma Delta E Z H Theta K Lambda M N Xi Pi P Sigma T Upsilon Phi X Psi Omega'.split(' '),
  glyphs: [...'ABΓΔEZHΘKΛMNΞΠPΣTΥΦXΨΩ'],
}

async function position(page, selector) {
  const point = await page.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)})
    if (!element || !element.getClientRects().length) return null
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const bounds = element.getBoundingClientRect()
    return [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2]
  })()`)
  assert.ok(point, 'visible Greek control missing: ' + selector)
  return point
}

async function click(page, selector) {
  await page.clickAt(...await position(page, selector))
}

async function openGroup(page, surface, group) {
  await page.clickLabel(surface.view)
  const hidden = await page.evaluate(`document.querySelector(${JSON.stringify(surface.dock + ' .keyboard-panel')}).hidden`)
  if (hidden) await click(page, surface.dock + ' .keyboard-toggle')
  await click(page, surface.dock + ' [aria-controls$="-group-' + group.tab + '"]')
}

async function resetGroup(page, surface) {
  await click(page, surface.dock + ' [aria-controls$="-group-basic"]')
  await click(page, surface.dock + ' .keyboard-toggle')
}

function keySelector(surface, group, id) {
  return surface.dock + ' [data-keyboard-group="' + group.tab + '"] [data-greek-template="' + id + '"]'
}

async function setSource(page, surface, value = '') {
  await page.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(surface.input)})
    input.value = ${JSON.stringify(value)}
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
}

async function editState(page, surface) {
  return page.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(surface.input)})
    const host = input.closest('.mq-host')
    const token = host.querySelector('.mq-tok:last-of-type')
    return {
      source: input.value, focused: document.activeElement === input,
      caretPath: host.querySelector('.mq-caret')?.closest('.mq-row')?.dataset.path ?? null,
      caretOffset: input.selectionEnd,
      glyph: token?.textContent ?? null,
      style: token ? getComputedStyle(token).fontStyle : null,
    }
  })()`)
}

async function checkLetters(page, surface, group) {
  await openGroup(page, surface, group)
  const labels = await page.evaluate(`[...document.querySelectorAll(${JSON.stringify(
    surface.dock + ' [data-keyboard-group="' + group.tab + '"] [data-greek-template]')})]
    .map(key => [key.dataset.greekTemplate, key.textContent])`)
  assert.deepEqual(labels, group.ids.map((id, i) => [id, group.glyphs[i]]))
  for (const [i, id] of group.ids.entries()) {
    await setSource(page, surface)
    await click(page, keySelector(surface, group, id))
    assert.deepEqual(await editState(page, surface), {
      source: id, focused: true, caretPath: '', caretOffset: id.length,
      glyph: group.glyphs[i], style: id === 'pi' ? 'normal' : 'italic',
    }, surface.view + ' ' + id)
  }
  await resetGroup(page, surface)
}

async function groupScreenshot(page, surface, group) {
  await page.s.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
  const selector = surface.dock + ' [data-keyboard-group="' + group.tab + '"]'
  const clip = await page.evaluate(`(() => {
    document.activeElement.blur()
    const panel = document.querySelector(${JSON.stringify(selector)})
    panel.scrollIntoView({ block: 'nearest' })
    const r = panel.getBoundingClientRect()
    const x = Math.floor(r.left + scrollX), y = Math.floor(r.top + scrollY)
    return { x, y, width: Math.ceil(r.right + scrollX) - x,
      height: Math.ceil(r.bottom + scrollY) - y, scale: 1 }
  })()`)
  const shot = await page.s.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true })
  return Buffer.from(shot.result.data, 'base64')
}

async function greekVisualDifference(page, measured, reference) {
  const sources = [measured, reference].map(value => 'data:image/png;base64,' + value.toString('base64'))
  return page.evaluate(`(async sources => {
    const [first, second] = await Promise.all(sources.map(async src => {
      const image = new Image()
      image.src = src
      await image.decode()
      return image
    }))
    if (first.width !== second.width || first.height !== second.height) return null
    const canvas = document.createElement('canvas')
    canvas.width = first.width
    canvas.height = first.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const pixels = [first, second].map(image => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0)
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data
    })
    let total = 0
    for (let i = 0; i < pixels[0].length; i += 4) {
      for (let c = 0; c < 3; c++) total += Math.abs(pixels[0][i + c] - pixels[1][i + c])
    }
    return total / (canvas.width * canvas.height * 3)
  })(${JSON.stringify(sources)})`)
}

async function checkGreekVisuals(page) {
  await page.s.send('Emulation.setDeviceMetricsOverride', {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  })
  try {
    await page.waitFor(() => page.evaluate('innerWidth === 1280'), 3000, 'Greek golden viewport')
    const startTheme = await page.evaluate('document.documentElement.dataset.theme')
    const snapshots = {}
    for (const theme of ['dark', 'light']) {
      if (await page.evaluate('document.documentElement.dataset.theme') !== theme) {
        await page.clickLabel(theme === 'light' ? 'Dark mode: on' : 'Dark mode: off')
      }
      for (const group of [lower, upper]) {
        await openGroup(page, solve, group)
        const png = await groupScreenshot(page, solve, group)
        const filename = group.tab + '-' + theme + '.png'
        snapshots[filename] = png
        const file = new URL('../ui/web/e2e/goldens/keyboard-' + filename, import.meta.url)
        if (process.env.QUOTIENT_UPDATE_GREEK_GOLDENS === '1') await writeFile(file, png)
        else {
          const score = await greekVisualDifference(page, png, await readFile(file))
          assert.ok(score !== null && score <= 6, filename + ' layout/style changed: ' + score)
        }
      }
    }
    for (const group of [lower, upper]) {
      const contrast = await greekVisualDifference(page, snapshots[group.tab + '-dark.png'], snapshots[group.tab + '-light.png'])
      assert.ok(contrast !== null && contrast >= 95, 'Greek theme captures must be distinct')
    }
    if (await page.evaluate('document.documentElement.dataset.theme') !== startTheme) {
      await page.clickLabel(startTheme === 'light' ? 'Dark mode: on' : 'Dark mode: off')
    }
    await resetGroup(page, solve)
  } finally {
    await page.s.send('Emulation.clearDeviceMetricsOverride')
  }
  return 'both alphabet panels match independently scoped light and dark PNGs'
}

async function copyMath(page, surface) {
  await page.key('a', 2)
  return page.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(surface.input)})
    const clip = new DataTransfer()
    input.dispatchEvent(new ClipboardEvent('copy', { clipboardData: clip, bubbles: true, cancelable: true }))
    return Object.fromEntries([...clip.types].map(type => [type, clip.getData(type)]))
  })()`)
}

async function pasteMath(page, surface, data) {
  await page.evaluate(`(() => {
    const clip = new DataTransfer()
    for (const [type, value] of Object.entries(${JSON.stringify(data)})) clip.setData(type, value)
    document.querySelector(${JSON.stringify(surface.input)}).dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: clip, bubbles: true, cancelable: true }))
  })()`)
}

export const greekKeyboardScenarios = [
  {
    name: 'QT-140 lowercase Greek clicks insert every letter in Solve',
    async fn(page) {
      await checkLetters(page, solve, lower)
      return '24 ordered source keys, glyphs, styles and carets'
    },
  },
  {
    name: 'QT-140 uppercase Greek clicks insert every design letter in Solve',
    async fn(page) {
      await checkLetters(page, solve, upper)
      return '22 ordered identifiers, including capital Pi and Upsilon'
    },
  },
  {
    name: 'QT-140 lowercase Greek clicks target only the active Graph expression',
    async fn(page) {
      const first = { input: '#rows .row:first-child input.row-input' }
      await page.clickLabel('Graph')
      await setSource(page, first, 'x')
      const hold = await page.evaluate("document.querySelector('#solve-input').value")
      await checkLetters(page, graph, lower)
      assert.equal(await page.evaluate("document.querySelector('#rows .row:first-child input.row-input').value"), 'x')
      assert.equal(await page.evaluate("document.querySelector('#solve-input').value"), hold)
      await page.clickLabel('Solve')
      return '24 active-row clicks, no neighbor or Solve source changed'
    },
  },
  {
    name: 'QT-140 uppercase Greek clicks target only the active Graph expression',
    async fn(page) {
      await page.clickLabel('Graph')
      const neighbor = await page.evaluate("document.querySelector('#rows .row:first-child input.row-input').value")
      await checkLetters(page, graph, upper)
      assert.equal(await page.evaluate("document.querySelector('#rows .row:first-child input.row-input').value"), neighbor)
      await page.clickLabel('Solve')
      return '22 clicks preserve the separate neighboring row'
    },
  },
  {
    name: 'QT-140 Greek groups form an even alphabet grid',
    async fn(page) {
      await openGroup(page, solve, lower)
      const geometry = await page.evaluate(`(() => {
        const group = document.querySelector('#solve-keyboard [data-keyboard-group=greek-lower]')
        const cells = [...group.querySelectorAll('button')].map(key => key.getBoundingClientRect())
        return { layout: getComputedStyle(group).display,
          rows: new Set(cells.map(cell => cell.top)).size,
          minWidth: Math.min(...cells.map(cell => cell.width)),
          minHeight: Math.min(...cells.map(cell => cell.height)) }
      })()`)
      assert.equal(geometry.layout, 'grid')
      assert.ok(geometry.rows >= 3 && geometry.minWidth >= 44 && geometry.minHeight >= 44)
      await resetGroup(page, solve)
      return '44px uniform cells in a responsive column grid'
    },
  },
  {
    name: 'QT-140 Greek insertion is one undoable and redoable edit',
    async fn(page) {
      await openGroup(page, solve, lower)
      await setSource(page, solve, 'x+')
      await page.evaluate(`(() => {
        const input = document.querySelector('#solve-input')
        input.dataset.greekNotices = '0'
        input.addEventListener('input', () => { input.dataset.greekNotices = String(+input.dataset.greekNotices + 1) })
      })()`)
      const count = () => page.evaluate("+document.querySelector('#solve-input').dataset.greekNotices")
      await click(page, keySelector(solve, lower, 'alpha'))
      assert.equal((await editState(page, solve)).source, 'x + alpha')
      assert.equal(await count(), 1)
      await page.key('z', 2)
      assert.equal((await editState(page, solve)).source, 'x+')
      await page.key('z', 10)
      assert.equal((await editState(page, solve)).source, 'x + alpha')
      assert.equal(await count(), 3)
      await resetGroup(page, solve)
      return 'exactly one source event per insertion, undo and redo'
    },
  },
  {
    name: 'QT-140 Greek mouse presses keep and replace the live editor selection',
    async fn(page) {
      await openGroup(page, solve, upper)
      await setSource(page, solve, 'x+1')
      await page.key('a', 2)
      const [x, y] = await position(page, keySelector(solve, upper, 'Gamma'))
      await page.s.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
      assert.equal((await editState(page, solve)).focused, true)
      await page.s.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
      assert.equal((await editState(page, solve)).source, 'Gamma')
      assert.equal((await editState(page, solve)).caretOffset, 5)
      await page.key('z', 2)
      assert.equal((await editState(page, solve)).source, 'x+1')
      await resetGroup(page, solve)
      return 'pointer preserves selected expression until activation; undo restores it'
    },
  },
  {
    name: 'QT-140 Greek keys fill structured fraction slots without moving outside',
    async fn(page) {
      await openGroup(page, solve, lower)
      await setSource(page, solve)
      await click(page, solve.dock + ' [data-keyboard-template="fraction"]')
      await click(page, keySelector(solve, lower, 'beta'))
      assert.equal((await editState(page, solve)).caretPath, '0.numerator')
      assert.equal((await editState(page, solve)).source, 'beta/')
      await page.key('Tab')
      await click(page, keySelector(solve, lower, 'pi'))
      assert.equal((await editState(page, solve)).caretPath, '0.denominator')
      assert.equal((await editState(page, solve)).source, 'beta/pi')
      await resetGroup(page, solve)
      return 'beta and pi remain in the intended numerator and denominator'
    },
  },
  {
    name: 'QT-140 adjacent Greek keys remain independent source factors',
    async fn(page) {
      await openGroup(page, solve, lower)
      await setSource(page, solve, '2')
      await click(page, keySelector(solve, lower, 'alpha'))
      await click(page, keySelector(solve, lower, 'beta'))
      assert.equal((await editState(page, solve)).source, '2alpha beta')
      const tokens = await page.evaluate("[...document.querySelectorAll('#solve-form .mq-tok')].map(token => token.textContent)")
      assert.deepEqual(tokens, ['2', 'α', 'β'])
      await page.key('Backspace')
      assert.equal((await editState(page, solve)).source, '2alpha')
      await page.s.send('Input.insertText', { text: 'x' })
      assert.equal((await editState(page, solve)).source, '2alpha x')
      await setSource(page, solve, 'beta')
      await page.key('Backspace')
      assert.equal((await editState(page, solve)).source, 'bet')
      await resetGroup(page, solve)
      return 'key glyphs keep their boundaries and delete atomically; typed names still edit normally'
    },
  },
  {
    name: 'QT-140 only the visible Greek key group participates in tab focus',
    async fn(page) {
      await openGroup(page, solve, lower)
      const state = () => page.evaluate(`(() => {
        const dock = document.querySelector('#solve-keyboard')
        const active = document.activeElement
        const panel = active.closest('[role=tabpanel]')
        const visible = [...dock.querySelectorAll('[data-greek-template]')].filter(key => key.getClientRects().length)
        return { focus: active.dataset.greekTemplate ?? null,
          group: panel?.dataset.keyboardGroup ?? null, count: visible.length,
          hiddenLower: dock.querySelector('[data-keyboard-group=greek-lower]').hidden }
      })()`)
      assert.equal((await state()).count, 24)
      await page.key('ArrowRight')
      assert.equal((await state()).count, 22)
      assert.equal((await state()).hiddenLower, true)
      await page.key('Tab')
      assert.deepEqual(await state(), { focus: 'A', group: 'greek-upper', count: 22, hiddenLower: true })
      await page.key('Escape')
      assert.equal(await page.evaluate("document.activeElement === document.querySelector('#solve-keyboard .keyboard-toggle')"), true)
      await openGroup(page, solve, lower)
      await resetGroup(page, solve)
      return 'roving tabs hide the other alphabet; Escape restores disclosure focus'
    },
  },
  {
    name: 'QT-140 native Enter and Space activate Greek keys without submitting Solve',
    async fn(page) {
      await openGroup(page, solve, upper)
      await page.evaluate(`(() => {
        const form = document.querySelector('#solve-form')
        form.dataset.greekSubmitted = 'no'
        form.addEventListener('submit', () => { form.dataset.greekSubmitted = 'yes' })
      })()`)
      for (const [id, key, code, number, value] of [
        ['Xi', 'Enter', 'Enter', 13, '\r'], ['Omega', ' ', 'Space', 32, ' '],
      ]) {
        await setSource(page, solve)
        await page.evaluate(`document.querySelector(${JSON.stringify(keySelector(solve, upper, id))}).focus()`)
        const event = { key, code, windowsVirtualKeyCode: number, nativeVirtualKeyCode: number }
        await page.s.send('Input.dispatchKeyEvent', { type: 'keyDown', text: value, unmodifiedText: value, ...event })
        await page.s.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
        assert.equal((await editState(page, solve)).source, id)
        assert.equal((await editState(page, solve)).focused, true)
      }
      assert.equal(await page.evaluate("document.querySelector('#solve-form').dataset.greekSubmitted"), 'no')
      await resetGroup(page, solve)
      return 'native activation inserts one letter and restores caret focus'
    },
  },
  {
    name: 'QT-140 both alphabets remain touchable in the 390px Graph rail',
    async fn(page) {
      await page.s.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
      })
      try {
        await page.waitFor(() => page.evaluate('innerWidth === 390'), 3000, 'mobile viewport')
        for (const [group, id] of [[lower, 'theta'], [upper, 'Upsilon']]) {
          await openGroup(page, graph, group)
          const fits = await page.evaluate(`(() => {
            const group = document.querySelector(${JSON.stringify(graph.dock + ' [data-keyboard-group="' + group.tab + '"]')})
            const frame = group.getBoundingClientRect()
            return [...group.querySelectorAll('button')].every(key => {
              const r = key.getBoundingClientRect()
              return r.width >= 44 && r.height >= 44 && r.left >= frame.left && r.right <= frame.right + 0.1
            })
          })()`)
          assert.equal(fits, true)
          await setSource(page, graph)
          const [x, y] = await position(page, keySelector(graph, group, id))
          await page.s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
          await page.s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          await page.waitFor(async () => (await editState(page, graph)).source === id, 3000, 'Greek touch insertion')
        }
        await resetGroup(page, graph)
      } finally {
        await page.s.send('Emulation.clearDeviceMetricsOverride')
      }
      await page.clickLabel('Solve')
      return '44px targets stay in bounds and real taps insert in both alphabets'
    },
  },
  {
    name: 'QT-140 Greek controls retain a visible focus outline in forced colors',
    async fn(page) {
      await openGroup(page, solve, lower)
      await page.s.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] })
      try {
        await page.key('Tab')
        const focused = await page.evaluate(`(() => {
          const el = document.activeElement
          const style = getComputedStyle(el)
          return { name: el.getAttribute('aria-label'), focus: el.matches(':focus-visible'),
            outline: style.outlineStyle, width: parseFloat(style.outlineWidth) }
        })()`)
        assert.deepEqual(focused, { name: 'Lowercase Greek alpha', focus: true, outline: 'solid', width: 2 })
      } finally {
        await page.s.send('Emulation.setEmulatedMedia', { features: [] })
      }
      await resetGroup(page, solve)
      return 'keyboard focus remains named and visibly outlined in high contrast'
    },
  },
  {
    name: 'QT-140 each workspace remembers its own Greek tab after reload',
    async fn(page) {
      await openGroup(page, solve, lower)
      await openGroup(page, graph, upper)
      await page.load()
      for (const [surface, group] of [[solve, lower], [graph, upper]]) {
        await page.clickLabel(surface.view)
        const observed = await page.evaluate(`(() => {
          const dock = document.querySelector(${JSON.stringify(surface.dock)})
          const active = dock.querySelector('[role=tabpanel]:not([hidden])')
          return { hidden: dock.querySelector('.keyboard-panel').hidden, group: active?.dataset.keyboardGroup }
        })()`)
        assert.deepEqual(observed, { hidden: false, group: group.tab })
        await resetGroup(page, surface)
      }
      await page.clickLabel('Solve')
      return 'both expanded states and different Greek alphabets persist independently'
    },
  },
  {
    name: 'QT-140 the Split-Screen Solve dock does not write into a focused Graph row',
    async fn(page) {
      await openGroup(page, solve, upper)
      await openGroup(page, graph, lower)
      await page.clickLabel('Split-Screen')
      await setSource(page, solve)
      await setSource(page, graph, 'x')
      await click(page, keySelector(solve, upper, 'Delta'))
      assert.equal((await editState(page, solve)).source, 'Delta')
      assert.equal((await editState(page, graph)).source, 'x')
      assert.equal((await editState(page, solve)).focused, true)
      await resetGroup(page, solve)
      await page.clickLabel('Graph')
      await resetGroup(page, graph)
      await page.clickLabel('Solve')
      return 'insertion dispatch respects its dock when both workspaces are visible'
    },
  },
  {
    name: 'QT-140 Greek constant and identifier kinds survive structured clipboard round trip',
    async fn(page) {
      await openGroup(page, solve, lower)
      await setSource(page, solve)
      await click(page, keySelector(solve, lower, 'pi'))
      await page.s.send('Input.insertText', { text: '+' })
      await click(page, solve.dock + ' [aria-controls$="-group-greek-upper"]')
      await click(page, keySelector(solve, upper, 'Pi'))
      await page.key('a', 2)
      const copied = await page.evaluate(`(() => {
        const input = document.querySelector('#solve-input')
        const clip = new DataTransfer()
        input.dispatchEvent(new ClipboardEvent('copy', { clipboardData: clip, bubbles: true, cancelable: true }))
        const types = [...clip.types]
        const mime = types.find(type => type.startsWith('application/') && type.includes('quotient'))
        const data = Object.fromEntries(types.map(type => [type, clip.getData(type)]))
        return { data, mime }
      })()`)
      assert.equal(copied.data['text/plain'], 'pi+Pi')
      assert.ok(copied.mime, 'structured clipboard type missing')
      const structure = JSON.parse(copied.data[copied.mime])
      const exactly = JSON.stringify(structure)
      assert.match(exactly, /"kind":"symbol","value":"pi"/)
      assert.match(exactly, /"kind":"identifier","value":"Pi"/)
      await setSource(page, solve)
      await page.evaluate(`(() => {
        const clip = new DataTransfer()
        for (const [type, text] of Object.entries(${JSON.stringify(copied.data)})) clip.setData(type, text)
        document.querySelector('#solve-input').dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: clip, bubbles: true, cancelable: true }))
      })()`)
      assert.equal((await editState(page, solve)).source, 'pi + Pi')
      await resetGroup(page, solve)
      return 'synthetic clipboard preserves lowercase pi and capital Pi distinctly'
    },
  },
  {
    name: 'QT-140 adjacent Greek factors survive a real plain-only clipboard round trip',
    async fn(page) {
      const pairs = [
        [[lower, 'alpha'], [lower, 'beta']],
        [[upper, 'A'], [upper, 'B']],
        [[lower, 'pi'], [upper, 'Pi']],
        [[upper, 'Pi'], [lower, 'pi']],
      ]
      for (const surface of [solve, graph]) {
        await openGroup(page, surface, lower)
        for (const pair of pairs) {
          await setSource(page, surface)
          for (const [group, id] of pair) {
            await click(page, surface.dock + ' [aria-controls$="-group-' + group.tab + '"]')
            await click(page, keySelector(surface, group, id))
          }
          const ids = pair.map(([, id]) => id)
          const expected = ids.join(' ')
          assert.equal((await editState(page, surface)).source, expected)
          const before = await copyMath(page, surface)
          assert.equal(before['text/plain'], expected, surface.view + ' plain copy')
          await setSource(page, surface)
          await pasteMath(page, surface, { 'text/plain': before['text/plain'] })
          assert.equal((await editState(page, surface)).source, expected, surface.view + ' plain paste')
          const after = await copyMath(page, surface)
          const structured = 'application/x-quotient-math+json'
          const exact = JSON.parse(after[structured]).root.children
          assert.deepEqual(exact.map(({ kind, value }) => [kind, value]),
            ids.map(id => [id === 'pi' ? 'symbol' : 'identifier', id]))
          assert.equal(after['text/latex'], before['text/latex'])
          // Plain parsing refreshes source spans; the structured schema
          // and mathematical tokens, rather than those spans, must agree.
          const original = JSON.parse(before[structured])
          assert.equal(JSON.parse(after[structured]).version, original.version)
          assert.deepEqual(exact.map(({ type, kind, value }) => [type, kind, value]),
            original.root.children.map(({ type, kind, value }) => [type, kind, value]))
        }
        await setSource(page, surface, 'alphabeta')
        const authored = await copyMath(page, surface)
        assert.equal(authored['text/plain'], 'alphabeta')
        await setSource(page, surface)
        await pasteMath(page, surface, { 'text/plain': authored['text/plain'] })
        assert.equal((await editState(page, surface)).source, 'alphabeta')
        await resetGroup(page, surface)
      }
      await page.clickLabel('Solve')
      return 'plain-only paste keeps lowercase/uppercase factors, both Pi orders, and authored names'
    },
  },
  {
    name: 'QT-140 native Home and End keep generated Greek letters atomic',
    async fn(page) {
      for (const surface of [solve, graph]) {
        await openGroup(page, surface, lower)
        for (const [prefix, key, remaining] of [['', 'alpha', ''], ['x+', 'beta', 'x + ']]) {
          await setSource(page, surface, prefix)
          await click(page, keySelector(surface, lower, key))
          await page.key('Home')
          assert.equal((await editState(page, surface)).caretOffset, 0)
          await page.key('End')
          const atEnd = await editState(page, surface)
          assert.equal(atEnd.caretOffset, atEnd.source.length)
          await page.key('Backspace')
          assert.equal((await editState(page, surface)).source, remaining, surface.view + ' generated ' + key)
        }
        await setSource(page, surface)
        await page.s.send('Input.insertText', { text: 'alpha' })
        await page.key('Home')
        await page.key('End')
        await page.key('Backspace')
        assert.equal((await editState(page, surface)).source, 'alph', surface.view + ' authored name')
        await resetGroup(page, surface)
      }
      await page.clickLabel('Solve')
      return 'native selection refresh preserves key-inserted glyphs without changing authored deletion'
    },
  },
  {
    name: 'QT-140 native refresh preserves both Greek glyph and generated call provenance',
    async fn(page) {
      for (const surface of [solve, graph]) {
        await openGroup(page, surface, lower)
        for (const alias of [
          ['basic', '[data-basic-template="sin"]'],
          ['trig', '[data-trig-key="sin"]'],
        ]) {
          await click(page, surface.dock + ' [aria-controls$="-group-greek-lower"]')
          await setSource(page, surface)
          await click(page, keySelector(surface, lower, 'alpha'))
          await click(page, surface.dock + ' [aria-controls$="-group-' + alias[0] + '"]')
          await click(page, surface.dock + ' ' + alias[1])
          assert.equal((await editState(page, surface)).source, 'alpha sin()')
          await page.key('Home')
          await page.key('End')
          await page.key('ArrowLeft')
          const refreshed = await editState(page, surface)
          assert.equal(refreshed.source, 'alpha sin()')
          assert.ok(refreshed.caretPath?.endsWith('.body'))
          await page.key('Backspace')
          assert.equal((await editState(page, surface)).source, 'alpha', surface.view + ' cancels generated call')
          await page.key('Backspace')
          assert.equal((await editState(page, surface)).source, '', surface.view + ' keeps Greek glyph atomic')
        }
        await click(page, surface.dock + ' [aria-controls$="-group-greek-lower"]')
        await setSource(page, surface)
        await click(page, keySelector(surface, lower, 'alpha'))
        await page.key('a', 2)
        await page.s.send('Input.insertText', { text: 'alpha' })
        await page.key('Home')
        await page.key('End')
        await page.key('Backspace')
        assert.equal((await editState(page, surface)).source, 'alph', surface.view + ' authored identical replacement')
        await resetGroup(page, surface)
      }
      await page.clickLabel('Solve')
      return 'Basic and trig calls and Greek glyphs retain separate provenance; authored replacements do not'
    },
  },
  {
    name: 'QT-140 implicit product source preserves native caret and Greek glyph provenance',
    async fn(page) {
      for (const surface of [solve, graph]) {
        await openGroup(page, surface, lower)
        async function makeFactor(text = '2') {
          await click(page, surface.dock + ' [aria-controls$="-group-greek-lower"]')
          await setSource(page, surface)
          await click(page, keySelector(surface, lower, 'alpha'))
          await page.s.send('Input.insertText', { text })
        }
        async function afterGreekGlyph() {
          await page.key('Home')
          await page.key('ArrowRight')
          assert.equal((await editState(page, surface)).caretOffset, 5, surface.view + ' after Greek name')
        }

        await makeFactor()
        const factor = await editState(page, surface)
        assert.equal(factor.source, 'alpha*2')
        assert.equal(factor.caretOffset, factor.source.length, surface.view + ' native caret at end')
        await page.s.send('Input.insertText', { text: '3' })
        const continued = await editState(page, surface)
        assert.equal(continued.source, 'alpha*23')
        assert.equal(continued.caretOffset, continued.source.length)
        await page.key('z', 2)
        assert.equal((await editState(page, surface)).source, 'alpha*2')
        await afterGreekGlyph()
        await page.key('Backspace')
        assert.equal((await editState(page, surface)).source, '2', 'adding a factor must not leave a literal separator')
        await page.key('z', 2)
        assert.equal((await editState(page, surface)).source, 'alpha*2')
        await page.key('Backspace')
        assert.equal((await editState(page, surface)).source, '2', 'undo preserves the Greek key provenance')

        for (const [tab, alias] of [['basic', '[data-basic-template="sin"]'], ['trig', '[data-trig-key="sin"]']]) {
          await makeFactor()
          await click(page, surface.dock + ' [aria-controls$="-group-' + tab + '"]')
          await click(page, surface.dock + ' ' + alias)
          assert.equal((await editState(page, surface)).source, 'alpha*2sin()')
          await page.key('Home')
          await page.key('End')
          await page.key('ArrowLeft')
          assert.ok((await editState(page, surface)).caretPath?.endsWith('.body'))
          await page.key('Backspace')
          assert.equal((await editState(page, surface)).source, 'alpha*2', 'untouched call cancels after native resync')
          await afterGreekGlyph()
          await page.key('Backspace')
          assert.equal((await editState(page, surface)).source, '2', 'Greek glyph also remains atomic')
        }

        await click(page, surface.dock + ' [aria-controls$="-group-greek-lower"]')
        await setSource(page, surface)
        await page.s.send('Input.insertText', { text: 'x*2' })
        await page.key('Home')
        await page.key('ArrowRight', 8)
        await click(page, keySelector(surface, lower, 'alpha'))
        assert.equal((await editState(page, surface)).source, 'alpha * 2')
        await afterGreekGlyph()
        await page.key('Backspace')
        assert.equal((await editState(page, surface)).source, ' * 2', 'the authored star remains')
        await setSource(page, surface)
        await page.s.send('Input.insertText', { text: 'alpha*2' })
        await page.evaluate(`document.querySelector(${JSON.stringify(surface.input)}).setSelectionRange(5, 5)`)
        await page.key('Backspace')
        assert.equal((await editState(page, surface)).source, 'alph*2', 'authored letters still delete separately')
        await resetGroup(page, surface)
      }
      await page.clickLabel('Solve')
      return 'native caret follows implicit products; Greek and call provenance survives without dropping authored stars'
    },
  },
  {
    name: 'QT-140 Greek group visual goldens match both themes',
    fn: checkGreekVisuals,
  },
]

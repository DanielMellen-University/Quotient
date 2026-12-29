// QT-146 uses real Chromium input against the separately served web app.
import assert from 'node:assert/strict'

const solve = { view: 'Solve', dock: '#solve-keyboard', input: '#solve-input' }
const graph = { view: 'Graph', dock: '#graph-keyboard', input: '#rows .row:nth-child(2) input.row-input' }
const key = ({ dock }, id) => dock + ' [data-scientific-key="' + id + '"]'

async function point(page, selector) {
  const p = await page.evaluate("(() => {const el = document.querySelector(" + JSON.stringify(selector) +
    "); if (!el || !el.getClientRects().length) return null; el.scrollIntoView({block:'nearest',inline:'nearest'});" +
    " const r = el.getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]})()")
  assert.ok(p, 'visible control missing: ' + selector)
  return p
}

async function click(page, selector) {
  await page.clickAt(...await point(page, selector))
}

async function reveal(page, surface) {
  await page.clickLabel(surface.view)
  const { dock } = surface
  if (await page.evaluate('document.querySelector(' + JSON.stringify(dock + ' .keyboard-panel') + ').hidden')) {
    await click(page, dock + ' .keyboard-toggle')
  }
  await click(page, dock + ' [role=tab][aria-label="Numeric keypad"]')
}

async function setSource(page, surface, text = '') {
  await page.evaluate("(() => {const el = document.querySelector(" + JSON.stringify(surface.input) +
    "); el.value = " + JSON.stringify(text) + "; el.focus(); el.setSelectionRange(el.value.length, el.value.length);" +
    " el.dispatchEvent(new Event('input',{bubbles:true}));})()")
}

function editorState(page, surface) {
  return page.evaluate("(() => {const el = document.querySelector(" + JSON.stringify(surface.input) +
    "); const caret = el.closest('.mq-host').querySelector('.mq-caret');return {source:el.value," +
    " focused:document.activeElement===el,path:caret?.closest('.mq-row').dataset.path ?? null};})()")
}

async function keys(page, surface, ...ids) {
  for (const id of ids) await click(page, key(surface, id))
}

export const scientificKeypadScenarios = [{
  name: 'QT-146 digits and decimal use one literal under real clicks',
  async fn(page) {
    await reveal(page, solve)
    await setSource(page, solve)
    await keys(page, solve, '7', '8', '9', '4', '5', '6', '1', '2', '3', '0', 'decimal', '5', 'decimal')
    assert.deepEqual(await editorState(page, solve), {source:'7894561230.5', focused:true, path:''})
    await keys(page, solve, 'clear', 'decimal', '2')
    assert.equal((await editorState(page, solve)).source, '0.2')
    return 'all ten digits coalesce, repeated decimal is refused, leading decimal starts with zero'
  },
}]

scientificKeypadScenarios.push({
  name: 'QT-146 Graph keypad builds equations, grouping and arithmetic without changing adjacent fields',
  async fn(page) {
    await reveal(page, graph)
    const neighbor = () => page.evaluate("document.querySelector('#rows .row:first-child input.row-input').value")
    const before = {other:await neighbor(), solve:(await editorState(page, solve)).source}
    await setSource(page, graph)
    await keys(page, graph, 'y', 'equals', 'open', 'x', 'plus', '2', 'close', 'multiply', '3', 'minus', '4', 'divide', '5')
    assert.deepEqual(await editorState(page, graph), {
      source:'y = (x + 2) * 3 - 4/5', focused:true, path:'6.denominator',
    })
    assert.deepEqual({other:await neighbor(), solve:(await editorState(page, solve)).source}, before)
    return 'real x/y, equals, parentheses and four arithmetic buttons target only the selected Graph row'
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 scientific functions keep exact source and move into their intended slots',
  async fn(page) {
    await reveal(page, solve)
    for (const id of ['sqrt','root']) {
      assert.ok(await page.evaluate('!!document.querySelector(' + JSON.stringify(key(solve,id) + ' .mq-math') + ')'))
    }
    for (const [id, initial, slot, entered, source] of [
      ['sqrt', '', '0.radicand', ['9'], 'sqrt(9)'],
      ['absolute', '', '0.body', ['4'], '|4|'],
      ['root', '', '0.index', ['3', 'Tab', '8'], 'nthroot(3, 8)'],
      ['log', '', '0.base', ['2', 'Tab', '8'], 'log(8, 2)'],
      ['square', '5', '', [], '5^2'],
      ['power', '2', '0.upper', ['6'], '2^6'],
      ['factorial', '4', '', [], '4!'],
      ['inverse', '5', '', [], '1/5'],
      ['pi', '', '', [], 'pi'],
    ]) {
      await setSource(page, solve, initial)
      await keys(page, solve, id)
      assert.equal((await editorState(page, solve)).path, slot, id + ' caret')
      for (const input of entered) {
        if (input === 'Tab') await page.key('Tab')
        else await keys(page, solve, input)
      }
      assert.equal((await editorState(page, solve)).source, source, id + ' source')
    }
    return 'nine common function/constant actions preserve template arguments, slot order and source'
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 Clear affects only the active editor and is undoable',
  async fn(page) {
    for (const surface of [solve, graph]) {
      await reveal(page, surface)
      await setSource(page, surface, '3 + 4')
      await page.evaluate("(() => {const el=document.querySelector(" + JSON.stringify(surface.input) +
        "); el.dataset.scientificChanges='0';el.addEventListener('input',()=>{el.dataset.scientificChanges=String(+el.dataset.scientificChanges+1)});})()")
      const count = () => page.evaluate("+document.querySelector(" + JSON.stringify(surface.input) + ').dataset.scientificChanges')
      await keys(page, surface, 'clear')
      assert.equal((await editorState(page, surface)).source, '')
      assert.equal(await count(), 1)
      await keys(page, surface, 'clear')
      assert.equal(await count(), 1, 'clearing empty input must not enqueue history')
      await page.key('z', 2)
      assert.equal((await editorState(page, surface)).source, '3 + 4')
      await page.key('z', 10)
      assert.equal((await editorState(page, surface)).source, '')
      assert.equal(await count(), 3)
    }
    return 'each clear/undo/redo emits exactly one source event in Solve and Graph'
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 numeric controls fit the mobile Graph rail and respond to a true touch',
  async fn(page) {
    try {
      for (const width of [390, 320]) {
        await page.s.send('Emulation.setDeviceMetricsOverride', {
          width, height: 844, deviceScaleFactor: 1, mobile: true,
        })
        await page.waitFor(() => page.evaluate('innerWidth === ' + width), 3000, 'mobile width was not applied')
        await reveal(page, graph)
        const geometry = await page.evaluate('(() => {' +
          " const grid=document.querySelector('#graph-keyboard .scientific-grid');"+
          " const box=grid.getBoundingClientRect(),rail=grid.closest('#rail').getBoundingClientRect();"+
          " const sizes=[...grid.querySelectorAll('button')].map(button=>button.getBoundingClientRect());"+
          " return {count:sizes.length,fit:box.right<=rail.right&&sizes.every(r=>r.left>=box.left-.1&&r.right<=box.right+.1&&r.width>=44&&r.height>=44),rows:new Set(sizes.map(r=>r.y)).size};})()")
        assert.equal(geometry.count, 30)
        assert.ok(geometry.fit && geometry.rows >= 6, 'key targets do not fit at ' + width + 'px')
      }
      await setSource(page, graph)
      const [x,y] = await point(page,key(graph,'8'))
      await page.s.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{x,y}]})
      await page.s.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]})
      await page.waitFor(async () => (await editorState(page, graph)).source === '8', 3000, 'touch did not insert 8')
    } finally {
      await page.s.send('Emulation.clearDeviceMetricsOverride')
    }
    return 'all 30 keys are at least 44×44 on 390px and 320px layouts; real touch inserts a digit'
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 Degrees is explicitly unavailable rather than a misleading input-only toggle',
  async fn(page) {
    for (const surface of [solve, graph]) {
      await reveal(page, surface)
      await setSource(page, surface, 'sin(90)')
      const select = surface.dock + ' .scientific-degrees'
      const mode = () => page.evaluate("(() => {const b=document.querySelector(" + JSON.stringify(select) +
        ");const group=b.closest('[role=group]');return {disabled:b.disabled,name:group.getAttribute('aria-label')," +
        "value:group.querySelector('.scientific-radians').textContent,note:document.getElementById(b.getAttribute('aria-describedby')).textContent};})()")
      const before = await mode()
      assert.deepEqual(before, {disabled:true,name:'Angle mode',value:'Radians active',note:'Degrees is not available for web evaluation yet.'})
      await click(page, select)
      assert.deepEqual(await mode(), before)
      assert.equal((await editorState(page, surface)).source, 'sin(90)')
    }
    return 'the active radians status and associated unavailable explanation are honest in both workspaces'
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 native Enter and Space activate named controls without submitting the Solve form',
  async fn(page) {
    await reveal(page, solve)
    await setSource(page, solve)
    await page.evaluate("document.querySelector('#solve-form').addEventListener('submit',()=>{document.body.dataset.scientificSubmit='yes'});delete document.body.dataset.scientificSubmit")
    for (const [digit, name, code, vk, text] of [['2','Enter','Enter',13,'\r'], ['5',' ','Space',32,' ']]) {
      await page.evaluate('document.querySelector(' + JSON.stringify(key(solve,digit)) + ').focus()')
      const event = {key:name,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk}
      await page.s.send('Input.dispatchKeyEvent', {type:'keyDown',text,unmodifiedText:text,...event})
      await page.s.send('Input.dispatchKeyEvent', {type:'keyUp',...event})
    }
    assert.deepEqual(await editorState(page, solve), {source:'25',focused:true,path:''})
    assert.equal(await page.evaluate('document.body.dataset.scientificSubmit ?? null'), null)
    return 'native Enter/Space both transfer focus to the editor without triggering Solve'
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 Backspace drops an automatic reciprocal 1 but keeps an authored numerator',
  async fn(page) {
    for (const [surface, prefix] of [[solve, 'x + '], [graph, 'y = ']]) {
      await reveal(page, surface)
      await setSource(page, surface, prefix)
      await keys(page, surface, 'inverse')
      assert.equal((await editorState(page, surface)).source, prefix + '1/')
      await page.key('Backspace')
      assert.equal((await editorState(page, surface)).source, prefix)
      await keys(page, surface, '1', 'divide')
      await page.key('Backspace')
      assert.equal((await editorState(page, surface)).source, prefix + '1')
    }
    return 'cancelling a fresh reciprocal drops only the preset; an entered numerator survives in Solve and Graph'
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 factorial groups complete powers and reciprocals before the postfix',
  async fn(page) {
    for (const surface of [solve,graph]) {
      await reveal(page,surface)
      for (const [pre, raw, source, latex] of [
        [['3','square'],'3^2','(3^2)!','\\left({3}^{2}\\right) !'],
        [['4','inverse'],'1/4','(1/4)!','\\left(\\frac{1}{4}\\right) !'],
      ]) {
        await setSource(page,surface)
        await keys(page,surface,...pre,'factorial')
        assert.deepEqual(await editorState(page,surface),{source,focused:true,path:''})
        assert.ok(await page.evaluate('!!document.querySelector(' + JSON.stringify(surface.input) + ").closest('.mq-host').querySelector('.mq-delim-paren')"))
        await page.key('z',2)
        assert.equal((await editorState(page,surface)).source,raw)
        await page.key('z',10)
        assert.equal((await editorState(page,surface)).source,source)
        await page.key('a',2)
        const copied = await page.evaluate("(() => {const el=document.querySelector(" + JSON.stringify(surface.input) +
          ");const transfer=new DataTransfer();el.dispatchEvent(new ClipboardEvent('copy',{clipboardData:transfer,bubbles:true,cancelable:true}));" +
          " return {plain:transfer.getData('text/plain'),latex:transfer.getData('text/latex')};})()")
        assert.deepEqual(copied,{plain:source,latex})
      }
      await setSource(page,surface,'sin(x)')
      await keys(page,surface,'factorial')
      assert.equal((await editorState(page,surface)).source,'sin(x)!')
    }
    return 'powers and fractions use explicit grouped source, visible parentheses, single undo/redo and grouped plain/LaTeX copy'
  },
})

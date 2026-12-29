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


async function setAngle(page, mode, surface = solve) {
  await reveal(page, surface)
  await click(page, surface.dock + ' .scientific-angle [data-angle-mode="' + mode + '"]')
}

function resultState(page) {
  return page.evaluate("(() => {const o=document.getElementById('solve-output'),a=o.querySelector('.answer');return {answer:a?a.dataset.answer:null,text:o.textContent,meta:o.querySelector('.meta')?.textContent||'',steps:o.querySelectorAll('.step-n').length};})()")
}

async function submitSolve(page, text) {
  await page.clickLabel('Solve')
  await setSource(page, solve, text)
  await page.evaluate("document.getElementById('solve-output').replaceChildren()")
  await page.clickLabel('Solve now')
  await page.waitFor(() => page.evaluate("!!document.querySelector('#solve-output .answer, #solve-output .error-card')"), 5000, 'no result for ' + text)
  return resultState(page)
}

function resetAngle(page) {
  return page.evaluate("import('./keyboard-panel.js').then(k => { k.chooseAngleMode('rad'); if(document.documentElement.dataset.theme!=='dark') document.getElementById('theme-btn').click(); })")
}

function canvasData(page) {
  return page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(document.getElementById('graph-canvas').toDataURL()))))")
}

async function packChecks() {
  const loader = globalThis.__quotientPacks
  const core = await loader.load('core'), graph = await loader.load('graph2d')
  if (core.status !== 'ready' || graph.status !== 'ready') return { error: 'packs did not load' }
  const c = core.instance, g = graph.instance
  const scalar = (expression, angleMode) => c.call({v:1,op:'evaluate',input:JSON.stringify({expression,angleMode})}).result.value
  const v2 = expression => c.call({v:2,op:'core.evaluate',input:expression,options:{angleMode:'deg'}}).result.value
  const batch = angleMode => c.call({v:1,op:'eval_batch',input:JSON.stringify({expression:'sin(x)',xs:[0,30,90],angleMode})}).result.values
  const curves = {}
  for (const [op, expression] of [
    ['plot_explicit','y = sin(x)'], ['plot_explicit','y = {x < 3: sin(x), cos(x)}'],
    ['plot_implicit','y + sin(x) = 0'], ['plot_parametric','(cos(t), sin(t))'],
    ['plot_polar','r = sin(theta)'], ['plot_inequality','y < sin(x)'],
    ['find_roots','y = sin(x*20)'], ['find_extrema','y = cos(x*20)'],
  ]) {
    const d = g.call({v:2,op:'graph2d.'+op,input:expression,options:{angleMode:'deg'}})
    const r = g.call({v:2,op:'graph2d.'+op,input:expression})
    curves[op+':'+expression] = {ok:d.ok && r.ok, different:JSON.stringify(d.result)!==JSON.stringify(r.result), err:d.ok && r.ok ? null : JSON.stringify([d,r]).slice(0,400)}
  }
  const poi = g.call({v:1,op:'poi',input:{expressions:[{id:'a',expression:'y = sin(x)'}],xMin:10,xMax:350,angleMode:'deg'}}).result
  return {
    sin:scalar('sin(30)','deg'), asin:scalar('asin(0.5)','deg'),
    sinRad:scalar('sin(30)','rad'), asinRad:scalar('asin(0.5)','rad'),
    v2:v2('sin(30)'), batch:batch('deg'), batchRad:batch('rad'), curves,
    roots:poi.points.filter(p=>p.kind==='root').map(p=>Math.round(p.x)),
  }
}

scientificKeypadScenarios.push({
  name: 'QT-146 calculator and real packs agree in radians and degrees',
  async fn(page) {
    try {
      await setAngle(page, 'rad')
      const radSin = await submitSolve(page, 'sin(30)')
      const radAsin = await submitSolve(page, 'asin(0.5)')
      assert.notEqual(radSin.answer, null)
      assert.notEqual(radSin.answer, '0.5')
      assert.notEqual(radAsin.answer, '30')

      await setAngle(page, 'deg')
      assert.equal((await submitSolve(page, 'sin(30)')).answer, '0.5')
      const inverse = await submitSolve(page, 'asin(0.5)')
      assert.equal(inverse.answer, '30')
      assert.match(inverse.meta, /Degrees/)
      assert.equal((await submitSolve(page, 'sin(30°)')).answer, '0.5')
      const hyperbolicDeg = await submitSolve(page, 'sinh(2)')

      await submitSolve(page, 'sin(30)')
      await setAngle(page, 'rad')
      assert.equal((await resultState(page)).answer, radSin.answer, 'toggling re-evaluates the displayed result')
      assert.equal((await submitSolve(page, 'asin(0.5)')).answer, radAsin.answer)
      assert.equal((await submitSolve(page, 'sinh(2)')).answer, hyperbolicDeg.answer)

      await setAngle(page, 'deg')
      const derivative = await submitSolve(page, 'diff(sin(x), x)')
      assert.equal(derivative.answer, null)
      assert.match(derivative.text, /Switch to radians/)
      const equation = await submitSolve(page, 'sin(x) = 0')
      assert.equal(equation.answer, null)
      assert.match(equation.text, /Switch to radians/)

      const packs = await page.evaluate('(' + packChecks.toString() + ')()')
      assert.equal(packs.error, undefined)
      assert.equal(packs.sin, 0.5)
      assert.equal(packs.asin, 30)
      assert.equal(packs.v2, 0.5)
      assert.ok(Math.abs(packs.sinRad - Math.sin(30)) < 1e-9)
      assert.ok(Math.abs(packs.asinRad - Math.asin(0.5)) < 1e-9)
      assert.deepEqual(packs.batch, [0, 0.5, 1])
      assert.ok(Math.abs(packs.batchRad[1] - Math.sin(30)) < 1e-9)
      for (const [name, curve] of Object.entries(packs.curves)) {
        assert.ok(curve.ok && curve.different, name + ' ' + JSON.stringify(curve))
      }
      assert.deepEqual(packs.roots, [180])
      return 'calculator and real core and graph packs use the selected angle mode'
    } finally {
      await resetAngle(page)
    }
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 switching angle mode redraws the plot and survives a reload in the same session',
  async fn(page) {
    try {
      await setAngle(page, 'rad')
      await reveal(page, graph)
      const first = { ...graph, input: '#rows .row:nth-child(1) input.row-input' }
      await setSource(page, first, 'y = sin(x)')
      await setSource(page, graph, '')
      const before = await canvasData(page)
      await setAngle(page, 'deg', graph)
      const degrees = await canvasData(page)
      assert.notEqual(degrees, before, 'the plot is redrawn in degrees')
      assert.equal(await page.evaluate("document.getElementById('surface').dataset.angleMode"), 'deg')
      assert.equal(await page.evaluate("sessionStorage.getItem('quotient.angleMode')"), 'deg')
      await setAngle(page, 'rad', graph)
      assert.equal(await canvasData(page), before, 'returning to radians restores the radian plot')
      await setAngle(page, 'deg', graph)

      await page.evaluate("window.__angleReload = true; setTimeout(() => location.reload(), 0); true")
      await page.waitFor(() => page.evaluate("!window.__angleReload && document.getElementById('surface')?.dataset.ready === 'true'"), 15000, 'app did not reload')
      assert.equal(await page.evaluate("document.getElementById('graph-angle-mode').hidden"), false)
      assert.equal(await page.evaluate("[...document.querySelectorAll('.keyboard-angle-badge')].every(e => !e.hidden && e.textContent === 'Degrees')"), true)
      for (const dock of [solve.dock, graph.dock]) {
        assert.equal(await page.evaluate("document.querySelector(" + JSON.stringify(dock + ' [data-angle-mode="deg"]') + ").getAttribute('aria-pressed')"), 'true')
      }
      assert.equal((await submitSolve(page, 'sin(30)')).answer, '0.5')
      return 'plot redraws in both directions and the chosen mode is restored after reloading'
    } finally {
      await resetAngle(page)
    }
  },
})

scientificKeypadScenarios.push({
  name: 'QT-146 Basic degree key enters a degree value once in either mode',
  async fn(page) {
    try {
      for (const mode of ['rad', 'deg']) {
        await setAngle(page, mode)
        await click(page, '#solve-keyboard [role=tab][aria-label="Basic"]')
        await setSource(page, solve)
        await click(page, '#solve-keyboard [data-basic-template="degrees"]')
        await page.s.send('Input.insertText', { text: '90' })
        await page.waitFor(() => page.evaluate("document.getElementById('solve-input').value.includes('90')"), 3000, 'degree value was not entered')
        await page.evaluate("document.getElementById('solve-output').replaceChildren()")
        await page.clickLabel('Solve now')
        await page.waitFor(() => page.evaluate("!!document.querySelector('#solve-output .answer')"), 5000, 'no degree-key result')
        const result = await resultState(page)
        if (mode === 'deg') assert.equal(result.answer, '90')
        else assert.match(result.answer, /pi|π|1\.570/)
      }
      return 'the Basic degree key keeps its value in degrees and converts once in radians'
    } finally {
      await resetAngle(page)
    }
  },
})

function angleGeometry(id) {
  const dock = document.getElementById(id)
  const controls = [...dock.querySelectorAll('.scientific-angle button, .scientific-grid button')]
  const bad = controls.flatMap(el => {
    const r = el.getBoundingClientRect()
    return r.width < 43.99 || r.height < 43.99 || r.left < -0.5 || r.right > innerWidth + 0.5
      ? [(el.dataset.scientificKey || el.dataset.angleMode || el.id) + ':' + [r.left,r.width,r.height].map(Math.round).join(',')] : []
  })
  const rgba = value => {
    const m = value.match(/[0-9.]+/g)
    return m ? m.map(Number) : [0,0,0,0]
  }
  const background = el => {
    const layers = []
    for (let n = el; n; n = n.parentElement) layers.push(rgba(getComputedStyle(n).backgroundColor))
    let color = [255,255,255]
    for (const layer of layers.reverse()) {
      const a = layer.length > 3 ? layer[3] : 1
      color = color.map((c,i) => layer[i]*a + c*(1-a))
    }
    return color
  }
  const lum = c => c.map(v => { v/=255; return v<=0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4 }).reduce((s,v,i)=>s+v*[0.2126,0.7152,0.0722][i],0)
  const contrast = [...dock.querySelectorAll('.scientific-angle button, .scientific-angle-note, .keyboard-angle-badge')].map(el => {
    const a = lum(rgba(getComputedStyle(el).color)), b = lum(background(el))
    return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)
  })
  return {bad, contrast, theme:document.documentElement.dataset.theme,
    active:dock.querySelector('.scientific-angle-note').textContent,
    overflow:document.documentElement.scrollWidth > innerWidth + 1 || document.querySelector('.workspace').getBoundingClientRect().right > innerWidth + 1}
}

scientificKeypadScenarios.push({
  name: 'QT-146 angle controls are touch sized and readable in light and dark on 320px and 390px screens',
  async fn(page) {
    try {
      for (const theme of ['dark', 'light']) {
        await page.evaluate("(() => { if (document.documentElement.dataset.theme !== " + JSON.stringify(theme) + ") document.getElementById('theme-btn').click() })()")
        for (const width of [320, 390]) {
          await page.s.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true })
          await page.waitFor(() => page.evaluate('innerWidth === ' + width), 3000, 'mobile width was not applied')
          for (const surface of [solve, graph]) {
            await setAngle(page, 'deg', surface)
            const info = await page.evaluate('(' + angleGeometry.toString() + ')(' + JSON.stringify(surface.dock.slice(1)) + ')')
            const label = theme + ' ' + width + 'px ' + surface.view
            assert.deepEqual(info.bad, [], label + ' touch targets')
            assert.equal(info.theme, theme, label)
            assert.equal(info.active, 'Degrees active', label)
            assert.ok(info.contrast.every(c => c >= 4.5), label + ' contrast ' + JSON.stringify(info.contrast))
            assert.equal(info.overflow, false, label + ' horizontal overflow')
          }
        }
      }
      return 'keypad keys and angle controls are at least 44×44 px with readable light and dark colors'
    } finally {
      await page.s.send('Emulation.clearDeviceMetricsOverride')
      await resetAngle(page)
    }
  },
})

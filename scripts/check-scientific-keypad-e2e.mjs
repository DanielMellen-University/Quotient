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

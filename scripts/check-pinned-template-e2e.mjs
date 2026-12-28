// QT-137 drives real pointer/keyboard input through the production web surface.
import assert from 'node:assert/strict'

const solve = { dock: '#solve-keyboard', input: '#solve-input' }
const graph = { dock: '#graph-keyboard', input: '#rows .row:nth-child(2) input.row-input' }

async function click(page, selector) {
  const pos = await page.evaluate("(() => { const el = document.querySelector(" + JSON.stringify(selector) +
    "); if (!el || !el.getClientRects().length) return null; el.scrollIntoView({block:'nearest',inline:'nearest'});" +
    "const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()")
  assert.ok(pos, 'visible control missing: ' + selector)
  await page.clickAt(...pos)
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

export const pinnedTemplateScenarios = [
  {
    name: 'QT-137 a pinned square focuses and fills the first Solve slot',
    async fn(page) {
      await solveKeys(page, [square])
      return 'real click and typing produce 3^2'
    },
  },
]

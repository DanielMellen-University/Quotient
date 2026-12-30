// See All operation picker and command palette markup (QT-132).
// Both render registry entries only, so the menu and the palette always list
// the same operations as the Solve chips.

import { esc } from './mathfmt.js'
import { commandPaletteItems, groupBySubject, searchOperations, validateOperationInputs } from './operation-registry.js'

function statusNote(op) {
  return op.status === 'pack_pending' ? '<small>Coming soon</small>' : ''
}

function itemButton(op, role, applies) {
  const mark = applies === undefined ? '' : ' data-applies="' + (applies ? 'true' : 'false') + '"'
  return '<button type="button" role="' + role + '" data-op="' + esc(op.id) + '" data-status="' + esc(op.status) + '"' + mark + '>' +
    '<span>' + esc(op.label) + '</span>' + statusNote(op) + '</button>'
}

// An operation applies when it is ready and the current input satisfies its inputs.
export function operationApplies(op, text) {
  const value = String(text || '').trim()
  if (!value || op.status !== 'ready') return false
  return validateOperationInputs(op.id, value).ok
}

// Grouped See All menu. A non-empty query switches to a flat ranked list.
// input is the current Solve input; operations that apply to it are marked.
export function seeAllHtml(query = '', input) {
  const q = String(query || '').trim()
  const applies = input === undefined ? () => undefined : op => operationApplies(op, input)
  const search = '<input type="search" id="see-all-search" aria-label="Search operations" placeholder="Search operations" value="' + esc(query) + '" autocomplete="off" spellcheck="false">'
  if (q) {
    const hits = searchOperations(q)
    if (!hits.length) return search + '<p class="see-all-empty">No operations match "' + esc(q) + '".</p>'
    return search + '<div class="see-all-grid" role="listbox" aria-label="Matching operations">' + hits.map(op => itemButton(op, 'option', applies(op))).join('') + '</div>'
  }
  return search + groupBySubject().map(group =>
    '<section class="see-all-group" aria-label="' + esc(group.subject) + '"><h3>' + esc(group.subject) + '</h3>' +
    '<div class="see-all-grid">' + group.operations.map(op => itemButton(op, 'menuitem', applies(op))).join('') + '</div></section>'
  ).join('')
}

// Command palette list, built from the same registry search.
export function paletteHtml(query = '') {
  const items = commandPaletteItems(query, { limit: 12 })
  if (!items.length) return '<p class="see-all-empty">No commands match.</p>'
  return '<ul class="palette-list" role="listbox" aria-label="Commands">' + items.map((item, i) =>
    '<li role="option" aria-selected="' + (i === 0) + '"><button type="button" data-op="' + esc(item.id) + '">' +
    '<span>' + esc(item.title) + '</span><small>' + esc(item.subtitle) + '</small></button></li>'
  ).join('') + '</ul>'
}

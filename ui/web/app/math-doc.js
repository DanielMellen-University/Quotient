// QT-125: structured math document tree edited by the WYSIWYG editor.
// The tree is the source of truth; engine source, plain text, and LaTeX are
// derived from it (docs/V2_ARCHITECTURE.md, section 19).

export const TOKEN_KINDS = ['number', 'identifier', 'operator', 'symbol']

export function placeholder() {
  return { type: 'placeholder' }
}

export function emptyRow() {
  return { type: 'row', children: [placeholder()] }
}

export function token(value, kind = 'symbol') {
  if (typeof value !== 'string' || value.length === 0) throw new Error('token value must be a non-empty string')
  if (!TOKEN_KINDS.includes(kind)) throw new Error('unknown token kind ' + kind)
  return { type: 'token', kind, value }
}

export function cloneNode(node) {
  if (node.type === 'row') return { type: 'row', children: node.children.map(cloneNode) }
  if (node.type === 'token') return { type: 'token', kind: node.kind, value: node.value }
  return { type: 'placeholder' }
}

export function row(children = []) {
  const list = children.map(cloneNode)
  return list.length === 0 ? emptyRow() : { type: 'row', children: list }
}

export function isEmptyRow(r) {
  return r.children.length === 1 && r.children[0].type === 'placeholder'
}

export function createDocument(root) {
  const doc = {
    root: root && root.length ? row(root) : emptyRow(),
    caret: { path: [], offset: 0 },
    anchor: null,
  }
  doc.caret.offset = isEmptyRow(doc.root) ? 0 : doc.root.children.length
  return doc
}

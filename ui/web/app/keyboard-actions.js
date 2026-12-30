// QT-138: the pinned keyboard actions are separate from the template keys.
import { getOperation, packForOperation, searchOperations, validateOperationInputs } from './operation-registry.js'

const PINNED_ACTION_IDS = Object.freeze([
  'algebra.solve_for',
  'functions.inverse',
  'calculus.tangent',
  'precalc.line',
])

// The registry owns operation metadata and labels, not the keyboard view.
export function pinnedKeyboardActions(lookup = getOperation) {
  return PINNED_ACTION_IDS.map(lookup).filter(Boolean)
}

const UPCOMING = Object.freeze({
  'functions.inverse': 'Inverse functions are not available yet (QT-163).',
  'precalc.line': 'The line constructor is not available yet.',
})

// Pack support is separate from an operation's registry status. A pending
// operation is never forwarded to an Auto fallback.
export function keyboardActionUnavailable(op, isAvailable = () => true) {
  if (op.status !== 'ready') return UPCOMING[op.id] || op.label + ' is not available yet.'
  if (!isAvailable(op.pack)) return 'The ' + op.pack + ' pack is not available.'
  if (!op.solveChip && !PINNED_ACTION_IDS.includes(op.id)) return op.label + ' is not available from the keyboard yet.'
  return ''
}

// Flat registry listing in the keyboard disclosure. Grouped discovery and
// command-palette integration are tracked separately in QT-147.
export function keyboardMenuActions(query = '', search = searchOperations) {
  return search(query).map(op => ({ operation: op, disabledReason: keyboardActionUnavailable(op) }))
}

const CONSTANTS = new Set(['pi', 'e', 'tau', 'inf', 'infinity', 'i'])
const TOKEN = /\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|[A-Za-z_\u0370-\u03ff][A-Za-z0-9_\u0370-\u03ff]*/g

function mapNames(text, fn) {
  return text.replace(TOKEN, (name, offset) => {
    if (/^\d/.test(name)) return name
    const call = /^\s*\(/.test(text.slice(offset + name.length))
    return call || CONSTANTS.has(name) ? name : fn(name)
  })
}

export function expressionVariables(text) {
  const vars = []
  mapNames(text, name => {
    if (!vars.includes(name)) vars.push(name)
    return name
  })
  return vars
}

function ungroup(text) {
  let s = text.trim()
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0
    let whole = true
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++
      else if (s[i] === ')' && --depth === 0 && i < s.length - 1) { whole = false; break }
    }
    if (!whole) break
    s = s.slice(1, -1).trim()
  }
  return s
}

// Tangent input accepted by the calculus pack: a scalar function of x, or an
// implicit equation in x and y.
export function tangentCurve(text) {
  if (text.includes('{') || text.includes('}') || text.includes('piecewise')) {
    throw new Error('Tangent does not support piecewise functions or domain restrictions yet.')
  }
  let curve = ungroup(text)
  if (!curve) throw new Error('Enter an expression or an equation.')
  if (curve.includes(',') || /[\[\]{}]/.test(curve)) {
    throw new Error('Tangent needs a scalar function of x or an equation in x and y. Tuples, lists, and matrices are not supported.')
  }
  if (/[<>≤≥≠!]/.test(curve)) throw new Error('Tangent needs an expression or a single equation, not an inequality.')
  if (/^tangent\s*\(/.test(curve)) throw new Error('Enter only the curve. Tangent will ask for the point.')
  const sides = curve.split('=')
  if (sides.length > 2 || sides.some(side => !side.trim())) throw new Error('Tangent needs a single equation with both sides filled in.')
  let implicit = false
  if (sides.length === 2) {
    const left = sides[0].trim()
    const right = sides[1].trim()
    const rv = expressionVariables(right)
    if ((left === 'y' || /^f\s*\(\s*x\s*\)$/.test(left)) && !rv.includes('y')) curve = ungroup(right)
    else implicit = true
  }
  const vars = expressionVariables(curve)
  const extra = vars.filter(v => implicit ? v !== 'x' && v !== 'y' : v !== 'x')
  if (extra.length) {
    throw new Error('Tangent supports ' + (implicit ? 'equations in x and y' : 'functions of x') + ' only; found ' + extra.join(', ') + '.')
  }
  if (implicit && !vars.includes('y')) throw new Error('An implicit equation for Tangent must contain y.')
  return { curve, implicit }
}

function scalar(value, label) {
  const s = String(value ?? '').trim()
  if (!s) throw new Error('Enter a value for ' + label + '.')
  if (/[,\[\]{}=<>]/.test(s)) throw new Error('Enter a single number for ' + label + ', not a tuple.')
  if (!/^[0-9A-Za-z+\-*/^().\s]+$/.test(s)) throw new Error('Enter a single number for ' + label + '.')
  return s
}

// Build the pack request from the registry entry. Input text is already
// normalized by the core parser for solve and tangent.
export function keyboardActionRequest(op, payload) {
  const text = String(payload.text ?? '').trim()
  if (!text) throw new Error('Enter an expression or an equation.')
  let source = text
  let values = {}
  let restore = value => value
  if (op.id === 'algebra.simplify') {
    values[op.inputs[0].name] = text
  } else if (op.id === 'algebra.solve_for') {
    const variable = payload.variable
    values = { [op.inputs[0].name]: text, [op.inputs[1].name]: variable }
    if (!variable) throw new Error('Choose a variable to solve for.')
    if (variable !== 'x') {
      const swap = value => mapNames(String(value), name => name === variable ? 'x' : name === 'x' ? variable : name)
      source = swap(text)
      restore = swap
    }
  } else if (op.id === 'calculus.tangent') {
    const { curve, implicit } = tangentCurve(text)
    const x = scalar(payload.x, 'x')
    const y = implicit ? scalar(payload.y, 'y') : null
    values = { [op.inputs[0].name]: curve, [op.inputs[1].name]: x }
    source = op.engineCommand + '(' + [curve, x, ...(implicit ? [y] : [])].join(', ') + ')'
  } else {
    throw new Error(op.label + ' is not available from the keyboard yet.')
  }
  const check = validateOperationInputs(op.id, values)
  if (!check.ok) {
    // The registry validator accepts ASCII variable names; Greek names are
    // swapped with x before the algebra pack receives the equation.
    const greekOnly = op.id === 'algebra.solve_for' && /^[\u0370-\u03ff][\u0370-\u03ff0-9_]*$/.test(payload.variable || '') &&
      check.errors.every(e => e.input === op.inputs[1].name)
    if (!greekOnly) throw new Error(check.errors[0].message)
  }
  return { op, pack: packForOperation(op.id, text), request: { v: 2, op: op.engineCommand, input: { source } }, restore }
}

// Decide whether an available pinned action applies to the current input.
// The core parser normalizes notation such as row(x) into a matrix.
export function keyboardActionApplies(id, source, parsed = null) {
  const text = String(source ?? '').trim()
  if (!text || text.includes('{') || text.includes('}')) return false
  if (parsed && (!parsed.ok || parsed.result.statements !== 1)) return false
  const current = parsed ? parsed.result.text : text
  if (id === 'algebra.solve_for') {
    return !/[\[\]{}]/.test(current) && expressionVariables(current).length > 0
  }
  if (id === 'calculus.tangent') {
    if (text.includes('piecewise')) return false
    try {
      tangentCurve(current)
      return true
    } catch {
      return false
    }
  }
  return true
}

function el(doc, tag, className = '', text = '') {
  const n = doc.createElement(tag)
  if (className) n.className = className
  if (text) n.textContent = text
  return n
}

export function mountKeyboardActions(dock, actions) {
  const doc = dock.ownerDocument
  const bottom = dock.querySelector('[data-keyboard-region="bottom"]')
  const panel = bottom.parentElement
  const buttons = new Map()
  let dialog = null
  let coreInstance = null
  let checkedInput = null
  let inputReason = ''

  function tangentInputReason() {
    if (!coreInstance) return ''
    const text = actions.readInput().trim()
    if (text === checkedInput) return inputReason
    checkedInput = text
    inputReason = ''
    if (!text) return ''
    try {
      if (text.includes('{') || text.includes('}') || text.includes('piecewise')) tangentCurve(text)
      const parsed = coreInstance.call({ v: 1, op: 'parse', input: text })
      if (parsed.ok) {
        if (parsed.result.statements !== 1) inputReason = 'Tangent needs one expression or equation.'
        else tangentCurve(parsed.result.text)
      } else {
        tangentCurve(text)
      }
    } catch (error) {
      // Syntax errors are reported when the user submits; unsupported curve
      // types disable the button before it is pressed.
      const parsed = coreInstance.call({ v: 1, op: 'parse', input: text })
      if (text.includes('{') || text.includes('}') || text.includes('piecewise')) inputReason = error.message
      else if (parsed.ok || /[,\[\]{}<>≤≥≠]/.test(text)) inputReason = error.message
    }
    return inputReason
  }

  function unavailable(id, withInput = true) {
    const reason = keyboardActionUnavailable(getOperation(id), actions.isAvailable)
    if (!reason && withInput && id === 'calculus.tangent') return tangentInputReason()
    return reason
  }

  function button(label, className = '') {
    const b = el(doc, 'button', ('keyboard-action ' + className).trim(), label)
    b.type = 'button'
    return b
  }

  let parsedSource = null
  let parsedInput = null

  function refresh() {
    const source = actions.readInput().trim()
    if (coreInstance && source && source !== parsedSource) {
      parsedSource = source
      parsedInput = coreInstance.call({ v: 1, op: 'parse', input: source })
    }
    let applies = false
    for (const [id, b] of buttons) {
      if (!keyboardActionUnavailable(getOperation(id), actions.isAvailable) &&
          keyboardActionApplies(id, source, coreInstance && source ? parsedInput : null)) applies = true
      const op = getOperation(id)
      const reason = unavailable(id)
      b.setAttribute('aria-disabled', String(Boolean(reason)))
      b.title = reason || (id === 'calculus.tangent'
        ? 'Tangent line to a function of x or an equation in x and y'
        : op.label + ' for the current input')
      const tip = doc.getElementById(b.getAttribute('aria-describedby'))
      if (tip && tip.textContent !== reason) tip.textContent = reason
      if (!reason) b.removeAttribute('data-unavailable')
      else b.dataset.unavailable = 'true'
    }
    if (!applies && bottom.contains(doc.activeElement)) {
      panel.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
    }
    bottom.hidden = !applies
  }

  function closeDialog(restore = true, cancelPending = restore) {
    if (!dialog) return
    if (cancelPending) pendingInput = null
    const old = dialog
    dialog = null
    if (old.element.open) old.element.close()
    old.element.remove()
    if (restore && old.trigger.isConnected) {
      if (bottom.hidden && bottom.contains(old.trigger)) {
        if (!panel.hidden) panel.querySelector('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
      } else old.trigger.focus()
    }
  }

  function openDialog(op, trigger, title) {
    closeDialog(false)
    const box = el(doc, 'dialog', 'keyboard-action-dialog')
    const form = el(doc, 'form')
    const heading = el(doc, 'h2', '', title)
    heading.id = dock.id + '-action-dialog-title'
    box.setAttribute('aria-labelledby', heading.id)
    const error = el(doc, 'p', 'keyboard-action-error')
    error.setAttribute('role', 'alert')
    error.hidden = true
    form.append(heading)
    box.append(form)
    dialog = { element: box, trigger }
    box.addEventListener('cancel', event => {
      event.preventDefault()
      closeDialog()
    })
    box.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeDialog()
      }
    })
    return {
      form,
      showError(message) { error.textContent = message; error.hidden = false },
      finish(submitLabel = op.shortLabel) {
        const controls = el(doc, 'div', 'keyboard-action-controls')
        const cancel = button('Cancel')
        cancel.addEventListener('click', () => closeDialog())
        controls.append(cancel)
        if (submitLabel) {
          const submit = button(submitLabel, 'keyboard-action-submit')
          submit.type = 'submit'
          controls.append(submit)
        }
        form.append(error, controls)
        panel.append(box)
        box.showModal()
        const first = form.querySelector('input, select, [data-variable], button')
        first?.focus()
      },
    }
  }

  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && dialog) {
      event.preventDefault()
      event.stopPropagation()
      closeDialog()
    }
  }, true)

  let generation = 0
  let pendingInput = null
  let pendingTicket = null

  function cancel() {
    if (pendingInput === null) return false
    const active = actions.isCurrent(pendingTicket)
    generation++
    pendingInput = null
    closeDialog(false)
    return active
  }

  async function start(id, trigger) {
    const index = ++generation
    const op = getOperation(id)
    const reason = op ? keyboardActionUnavailable(op, actions.isAvailable) : 'This operation is not available.'
    if (reason) return
    closeDialog(false)
    const ticket = actions.begin()
    let text = actions.readInput().trim()
    const original = text
    pendingInput = text
    pendingTicket = ticket
    const current = () => index === generation && actions.isCurrent(ticket)
    if (!text) { pendingInput = null; actions.fail(op, 'Enter an expression or an equation.'); return }
    const angleProblem = actions.checkAngle?.(text)
    if (angleProblem) { pendingInput = null; actions.fail(op, angleProblem); return }
    if (text.includes('{') || text.includes('}')) {
      pendingInput = null
      actions.fail(op, id === 'calculus.tangent'
        ? 'Tangent does not support piecewise functions or domain restrictions yet.'
        : op.label + ' does not support piecewise functions or domain restrictions yet.')
      return
    }
    if (id === 'calculus.tangent' && text.includes('piecewise')) {
      pendingInput = null
      actions.fail(op, 'Tangent does not support piecewise functions or domain restrictions yet.')
      return
    }

    async function execute(extra = {}, prompt = null) {
      let loadFailed = false
      pendingInput = original
      try {
        const active = getOperation(id)
        const why = keyboardActionUnavailable(active, actions.isAvailable)
        if (why) throw new Error(why)
        const blocked = actions.checkAngle?.([text, ...Object.values(extra).map(String)].join(' '))
        if (blocked) throw new Error(blocked)
        let prepared
        try { prepared = keyboardActionRequest(active, { text, ...extra }) }
        catch (error) {
          if (prompt) { prompt.showError(error.message); return }
          throw error
        }
        if (prompt) closeDialog(true, false)
        actions.loading(prepared.pack)
        const got = await actions.load(prepared.pack)
        if (!current()) return
        if (got.status !== 'ready') {
          loadFailed = true
          throw new Error(got.message || 'Could not load the ' + prepared.pack + ' pack.')
        }
        const response = got.instance.call(prepared.request)
        if (!response.ok) {
          const message = response.error?.message || 'The operation could not be completed.'
          if (id === 'calculus.tangent' && message === 'undef') throw new Error('The curve or its derivative is undefined at this point.')
          if (id === 'calculus.tangent' && message === 'fn') throw new Error('Tangent does not support this function at the selected point.')
          throw new Error(message)
        }
        const result = response.result || {}
        let answer = String(result.text ?? '')
        let steps = response.steps || []
        if (id === 'algebra.solve_for') {
          answer = prepared.restore(answer)
          const solutions = answer.split(',').map(s => s.trim())
          const solved = solutions.every(s => s.startsWith(extra.variable + ' = '))
          if (!solved && answer !== 'All real numbers' && answer !== 'No real solution' && answer !== 'No solution') {
            throw new Error('The algebra pack could not solve this equation for ' + extra.variable + '.')
          }
          // Steps from a renamed equation would show the swapped names.
          steps = extra.variable === 'x' ? steps : []
        }
        pendingInput = null
        actions.show(active, original, { text: answer, verified: result.verified === true, steps }, () => execute(extra))
      } catch (error) {
        if (current()) { pendingInput = null; actions.fail(op, error.message || String(error), loadFailed ? () => execute(extra) : null) }
      }
    }

    try {
      if (id === 'algebra.solve_for' || id === 'calculus.tangent') {
        const core = await actions.load('core')
        if (!current()) return
        if (core.status !== 'ready') throw new Error(core.message || 'Could not load the core pack.')
        if (id === 'calculus.tangent') {
          // Check the original spelling before parsing so tuples get a clear message.
          if (/^tangent\s*\(/.test(text)) throw new Error('Enter only the curve. Tangent will ask for the point.')
        }
        const parsed = core.instance.call({ v: 1, op: 'parse', input: text })
        if (!parsed.ok) {
          // Keep the tangent explanation for unsupported tuple input.
          if (id === 'calculus.tangent') tangentCurve(text)
          throw new Error(parsed.error?.message || 'The input could not be parsed.')
        }
        if (parsed.result.statements !== 1) throw new Error('Enter one expression or equation.')
        text = parsed.result.text
      }

      if (id === 'algebra.solve_for') {
        const vars = expressionVariables(text)
        if (!vars.length) throw new Error('Solve for needs an equation or expression with a variable.')
        if (vars.length === 1) { await execute({ variable: vars[0] }); return }
        const prompt = openDialog(op, trigger, 'Solve for which variable?')
        const choices = el(doc, 'div', 'keyboard-action-choices')
        for (const variable of vars) {
          const choice = button(variable)
          choice.dataset.variable = variable
          choice.setAttribute('aria-label', 'Solve for ' + variable)
          choice.addEventListener('click', () => { if (current()) execute({ variable }, prompt) })
          choices.append(choice)
        }
        prompt.form.addEventListener('submit', event => event.preventDefault())
        prompt.form.append(choices)
        prompt.finish(null)
        return
      }

      if (id === 'calculus.tangent') {
        const { implicit } = tangentCurve(text)
        const prompt = openDialog(op, trigger, 'Tangent line')
        const fields = el(doc, 'div', 'keyboard-action-fields')
        const inputs = {}
        for (const name of implicit ? ['x', 'y'] : ['x']) {
          const label = el(doc, 'label', '', 'Value of ' + name)
          const input = el(doc, 'input')
          input.type = 'text'
          input.name = name
          input.autocomplete = 'off'
          input.spellcheck = false
          label.append(input)
          fields.append(label)
          inputs[name] = input
        }
        prompt.form.append(fields)
        prompt.form.addEventListener('submit', event => {
          event.preventDefault()
          if (current()) execute({ x: inputs.x.value, y: inputs.y?.value }, prompt)
        })
        prompt.finish()
        return
      }
      await execute()
    } catch (error) {
      if (current()) { pendingInput = null; actions.fail(op, error.message || String(error)) }
    }
  }

  for (const op of pinnedKeyboardActions()) {
    const b = button(op.shortLabel)
    b.dataset.keyboardAction = op.id
    const tip = el(doc, 'span', 'keyboard-action-tip')
    tip.id = dock.id + '-tip-' + op.id.replace('.', '-')
    tip.hidden = true
    b.setAttribute('aria-describedby', tip.id)
    b.addEventListener('click', () => {
      refresh()
      if (unavailable(op.id)) return
      actions.activate(op.id, b)
    })
    bottom.append(b, tip)
    buttons.set(op.id, b)
  }
  const notice = el(doc, 'div', 'keyboard-action-notice')
  notice.hidden = true
  notice.setAttribute('aria-hidden', 'true')
  function showNotice(b) {
    const reason = b?.dataset?.keyboardAction && buttons.has(b.dataset.keyboardAction)
      ? unavailable(b.dataset.keyboardAction) : ''
    notice.textContent = reason
    notice.hidden = !reason
  }
  bottom.addEventListener('focusin', event => {
    showNotice(event.target.matches(':focus-visible') ? event.target : null)
  })
  bottom.addEventListener('focusout', () => showNotice(null))
  bottom.addEventListener('mouseover', event => {
    const b = event.target.closest('[data-keyboard-action]')
    if (b) showNotice(b)
  })
  bottom.addEventListener('mouseleave', () => {
    showNotice(bottom.contains(doc.activeElement) && doc.activeElement.matches(':focus-visible') ? doc.activeElement : null)
  })
  bottom.addEventListener('click', event => {
    const b = event.target.closest('[data-keyboard-action]')
    if (b) showNotice(b)
  })

  bottom.append(notice)

  const order = [...buttons.values()]
  bottom.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return
    const i = order.indexOf(event.target)
    if (i < 0) return
    let next = -1
    if (event.key === 'ArrowRight') next = (i + 1) % order.length
    else if (event.key === 'ArrowLeft') next = (i + order.length - 1) % order.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = order.length - 1
    if (next >= 0) {
      event.preventDefault()
      order[next].focus()
    }
  })
  refresh()
  actions.onChange?.(refresh)
  const schedule = () => queueMicrotask(refresh)
  for (const name of ['input', 'change']) doc.addEventListener(name, () => queueMicrotask(() => {
    refresh()
    showNotice(bottom.contains(doc.activeElement) && doc.activeElement.matches(':focus-visible') ? doc.activeElement : null)
  }))
  for (const name of ['focusin', 'pointerover']) doc.addEventListener(name, schedule)
  const observer = new doc.defaultView.MutationObserver(schedule)
  const watched = dock.id === 'graph-keyboard'
    ? doc.getElementById('rows')
    : doc.getElementById('solve-input')?.parentElement
  if (watched) observer.observe(watched, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] })
  actions.load('core').then(got => {
    if (got.status === 'ready') {
      coreInstance = got.instance
      refresh()
    }
  })
  doc.addEventListener('input', event => {
    if (dock.id !== 'solve-keyboard' || event.target !== doc.getElementById('solve-input')) return
    if (pendingInput !== null && actions.readInput().trim() !== pendingInput) {
      if (cancel()) actions.cancelled?.()
    }
  })

  return {
    refresh,
    cancel,
    run(id, trigger) {
      const b = buttons.get(id)
      if (b) return start(id, trigger || b)
    },
  }
}

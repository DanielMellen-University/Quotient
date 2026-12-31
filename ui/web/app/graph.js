// Canvas 2D coordinate plane: adaptive 1-2-5 grid, labeled axes,
// anti-aliased curves, and point-of-interest callouts.

import { mathPlain } from './mathfmt.js'

export const PALETTE = {
  dark: {
    bg: '#111318', minor: '#1a1d24', major: '#272b35', axis: '#8b93a3', label: '#a9b0be',
    pill: '#1f232c', pillBorder: '#3a404d', pillText: '#eef0f4', hover: 'rgba(255,255,255,0.18)',
    curves: ['#ff6b6b', '#4da3ff', '#3ecf8e', '#b18cff', '#ffa94d', '#f783ac', '#e3c84a', '#2ec4d6'],
  },
  light: {
    bg: '#ffffff', minor: '#f0f2f5', major: '#dfe3e9', axis: '#4a5160', label: '#4f5766',
    pill: '#ffffff', pillBorder: '#cfd5de', pillText: '#161a22', hover: 'rgba(0,0,0,0.14)',
    curves: ['#d63a3a', '#2d70b3', '#2f8f46', '#7a4fd0', '#d9730d', '#c2417f', '#8a7400', '#0e8a9a'],
  },
}

export function curveColor(theme, i) {
  const c = PALETTE[theme].curves
  return c[((i % c.length) + c.length) % c.length]
}

// Smallest 1, 2, or 5 times a power of ten that spans at least minPx.
export function gridStep(pxPerUnit, minPx = 80) {
  const raw = minPx / pxPerUnit
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  for (const m of [1, 2, 5, 10]) {
    if (m * mag >= raw * (1 - 1e-9)) return { step: m * mag, minor: m === 2 ? 4 : 5 }
  }
  return { step: 10 * mag, minor: 5 }
}

export function fmt(v, digits = 4) {
  if (!Number.isFinite(v)) return ''
  if (Math.abs(v) < 1e-10) return '0'
  const a = Math.abs(v)
  if (a >= 1e6 || a < 1e-4) return v.toExponential(2).replace(/\.?0+e/, 'e')
  return String(Number(v.toFixed(digits)))
}

function tickLabel(v, step) {
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  return fmt(v, Math.min(d, 8))
}

export class GraphView {
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.cx = 0
    this.cy = 0
    this.scale = 60
    this.w = 1
    this.h = 1
    this.theme = 'dark'
    this.curves = []
    this.pins = []
    this.bands = []
    this.pois = []
    this.hover = null
    this.pointHover = null
    this.pointSelected = null
    this.selected = 0
    this.showGrid = true
    this.polarGrid = false
    this.home = { cx: 0, cy: 0, span: 16 }
  }

  resize() {
    const r = this.canvas.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    const first = this.w <= 1
    this.w = r.width
    this.h = r.height
    this.dpr = dpr
    this.canvas.width = Math.round(r.width * dpr)
    this.canvas.height = Math.round(r.height * dpr)
    if (first) this.reset()
    return true
  }

  reset() {
    this.cx = this.home.cx
    this.cy = this.home.cy
    this.scale = Math.min(this.w, this.h) / this.home.span
  }

  bounds(pad = 0) {
    const hw = this.w / 2 / this.scale * (1 + pad)
    const hh = this.h / 2 / this.scale * (1 + pad)
    return { x0: this.cx - hw, x1: this.cx + hw, y0: this.cy - hh, y1: this.cy + hh }
  }

  sx(x) { return (x - this.cx) * this.scale + this.w / 2 }
  sy(y) { return this.h / 2 - (y - this.cy) * this.scale }
  wx(px) { return (px - this.w / 2) / this.scale + this.cx }
  wy(py) { return (this.h / 2 - py) / this.scale + this.cy }

  pan(dx, dy) {
    this.cx -= dx / this.scale
    this.cy += dy / this.scale
  }

  zoomAt(px, py, factor) {
    const x = this.wx(px), y = this.wy(py)
    this.scale = Math.min(1e7, Math.max(1e-5, this.scale * factor))
    this.cx = x - (px - this.w / 2) / this.scale
    this.cy = y + (py - this.h / 2) / this.scale
  }

  frame(points) {
    if (!points.length) { this.reset(); return }
    const xs = points.map(p => p.x).concat([0])
    const ys = points.map(p => p.y).concat([0])
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    const span = Math.max(x1 - x0, y1 - y0, 6) * 2.2
    this.cx = (x0 + x1) / 2
    this.cy = (y0 + y1) / 2
    this.scale = Math.min(this.w, this.h) / span
  }

  draw() {
    const c = this.ctx, p = PALETTE[this.theme]
    c.setTransform(this.dpr || 1, 0, 0, this.dpr || 1, 0, 0)
    c.fillStyle = p.bg
    c.fillRect(0, 0, this.w, this.h)
    const { step, minor } = gridStep(this.scale, this.w < 500 ? 64 : 84)
    const b = this.bounds()
    if (this.showGrid) this.drawGrid(c, p, b, step, minor)
    this.drawFills(c, p)
    this.drawAxes(c, p, b, step)
    for (const curve of this.curves) this.drawCurve(c, p, curve)
    this.drawEndpoints(c, p)
    this.drawPois(c, p)
    this.drawPins(c, p)
    this.drawPointLabels(c, p)
    this.drawInspectedPoints(c, p)
    if (this.hover) this.drawHover(c, p)
  }

  crisp(v) { return Math.round(v * (this.dpr || 1)) / (this.dpr || 1) + 0.5 / (this.dpr || 1) }

  drawGrid(c, p, b, step, minor) {
    c.lineWidth = 1
    if (this.polarGrid) {
      const ox = this.sx(0), oy = this.sy(0)
      const far = Math.hypot(Math.max(Math.abs(ox), Math.abs(this.w - ox)), Math.max(Math.abs(oy), Math.abs(this.h - oy)))
      c.strokeStyle = p.major
      c.beginPath()
      for (let r = step * this.scale, n = 0; r < far && n < 200; r += step * this.scale, n++) { c.moveTo(ox + r, oy); c.arc(ox, oy, r, 0, Math.PI * 2) }
      for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; c.moveTo(ox, oy); c.lineTo(ox + Math.cos(a) * far, oy + Math.sin(a) * far) }
      c.stroke()
      return
    }
    const lines = (s, color, skip) => {
      c.strokeStyle = color
      c.beginPath()
      for (let i = Math.floor(b.x0 / s); i * s <= b.x1; i++) {
        if (skip && i % skip === 0) continue
        const x = this.crisp(this.sx(i * s)); c.moveTo(x, 0); c.lineTo(x, this.h)
      }
      for (let i = Math.floor(b.y0 / s); i * s <= b.y1; i++) {
        if (skip && i % skip === 0) continue
        const y = this.crisp(this.sy(i * s)); c.moveTo(0, y); c.lineTo(this.w, y)
      }
      c.stroke()
    }
    lines(step / minor, p.minor, minor)
    lines(step, p.major, 0)
  }

  drawAxes(c, p, b, step) {
    const ox = this.sx(0), oy = this.sy(0)
    c.strokeStyle = p.axis
    c.lineWidth = 1.25
    c.beginPath()
    if (oy >= 0 && oy <= this.h) { const y = this.crisp(oy); c.moveTo(0, y); c.lineTo(this.w, y) }
    if (ox >= 0 && ox <= this.w) { const x = this.crisp(ox); c.moveTo(x, 0); c.lineTo(x, this.h) }
    c.stroke()
    c.font = '500 12px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    c.lineJoin = 'round'
    const text = (t, x, y, align, base) => {
      c.textAlign = align
      c.textBaseline = base
      c.lineWidth = 3.5
      c.strokeStyle = p.bg
      c.strokeText(t, x, y)
      c.fillStyle = p.label
      c.fillText(t, x, y)
    }
    const ly = Math.min(Math.max(oy + 6, 6), this.h - 20)
    for (let i = Math.ceil(b.x0 / step); i * step <= b.x1; i++) {
      if (i === 0) continue
      const x = this.sx(i * step)
      if (x < 14 || x > this.w - 14) continue
      text(tickLabel(i * step, step), x, ly, 'center', 'top')
    }
    const left = ox > 36
    const lx = left ? Math.min(ox - 7, this.w - 6) : Math.max(ox + 7, 6)
    for (let i = Math.ceil(b.y0 / step); i * step <= b.y1; i++) {
      if (i === 0) continue
      const y = this.sy(i * step)
      if (y < 10 || y > this.h - 10) continue
      text(tickLabel(i * step, step), lx, y, left ? 'right' : 'left', 'middle')
    }
    if (ox > 10 && ox < this.w - 10 && oy > 10 && oy < this.h - 20) text('0', ox - 7, oy + 6, 'right', 'top')
    c.font = 'italic 600 13px "Cambria Math", "STIX Two Math", Georgia, serif'
    text('x', this.w - 10, Math.min(Math.max(oy - 8, 18), this.h - 26), 'right', 'bottom')
    text('y', Math.min(Math.max(ox + 8, 8), this.w - 20), 10, 'left', 'top')
  }

  smoothPath(c, seg) {
    const n = seg.length / 2
    if (n < 3) { this.path(c, seg); return }
    const X = i => this.sx(seg[2 * i]), Y = i => this.sy(seg[2 * i + 1])
    c.moveTo(X(0), Y(0))
    for (let i = 1; i < n - 1; i++) c.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2)
    c.lineTo(X(n - 1), Y(n - 1))
  }

  path(c, seg) {
    c.moveTo(this.sx(seg[0]), this.sy(seg[1]))
    for (let i = 2; i < seg.length; i += 2) c.lineTo(this.sx(seg[i]), this.sy(seg[i + 1]))
  }

  drawFills(c, p) {
    for (const band of this.bands) {
      const owner = band.rowIds
        ? band.rowIds.map(id => this.curves.find(curve => curve.id === id)).find(Boolean)
        : this.curves[0]
      if (band.rowIds && !owner) continue
      const x0 = Number.isFinite(band.x0) ? this.sx(band.x0) : 0
      const x1 = Number.isFinite(band.x1) ? this.sx(band.x1) : this.w
      c.fillStyle = curveColor(this.theme, 0)
      c.globalAlpha = 0.12
      if (band.toAxis && owner) {
        for (const seg of owner.segments) {
          c.beginPath()
          let started = false, last = 0
          for (let i = 0; i < seg.length; i += 2) {
            if (seg[i] < band.x0 || seg[i] > band.x1) continue
            const X = this.sx(seg[i])
            if (!started) { c.moveTo(X, this.sy(0)); started = true }
            c.lineTo(X, this.sy(seg[i + 1])); last = X
          }
          if (started) { c.lineTo(last, this.sy(0)); c.fill() }
        }
      } else {
        c.fillRect(Math.max(0, x0), 0, Math.min(this.w, x1) - Math.max(0, x0), this.h)
      }
      c.globalAlpha = 1
    }
    for (const curve of this.curves) {
      if (!curve.fill) continue
      c.fillStyle = curveColor(this.theme, curve.color)
      c.globalAlpha = 0.16
      c.beginPath()
      if (curve.fill === 'mask') {
        const r = curve.rects || []
        for (let i = 0; i < r.length; i += 4) c.rect(this.sx(r[i]), this.sy(r[i + 1] + r[i + 3]), r[i + 2] * this.scale + 0.5, r[i + 3] * this.scale + 0.5)
      } else {
        for (const seg of curve.segments) {
          if (seg.length < 4) continue
          const a = [this.sx(seg[0]), this.sy(seg[1])]
          const z = [this.sx(seg[seg.length - 2]), this.sy(seg[seg.length - 1])]
          const edge = q => curve.fill === 'below' ? [q[0], this.h + 10] : curve.fill === 'above' ? [q[0], -10] : curve.fill === 'left' ? [-10, q[1]] : [this.w + 10, q[1]]
          c.moveTo(...edge(a))
          for (let i = 0; i < seg.length; i += 2) c.lineTo(this.sx(seg[i]), this.sy(seg[i + 1]))
          c.lineTo(...edge(z))
          c.closePath()
        }
      }
      c.fill()
      c.globalAlpha = 1
    }
  }

  drawCurve(c, p, curve) {
    const color = curveColor(this.theme, curve.color)
    if (curve.kind === 'point') {
      for (const seg of curve.segments) {
        c.beginPath(); c.arc(this.sx(seg[0]), this.sy(seg[1]), 5.5, 0, Math.PI * 2)
        c.fillStyle = color; c.fill(); c.lineWidth = 2; c.strokeStyle = p.bg; c.stroke()
      }
      return
    }
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.strokeStyle = color
    c.beginPath()
    const smooth = curve.kind !== 'explicit' && curve.kind !== 'constant'
    for (const seg of curve.segments) if (seg.length >= 2) smooth ? this.smoothPath(c, seg) : this.path(c, seg)
    if (curve.id === this.selected) {
      c.globalAlpha = 0.22; c.lineWidth = 9; c.stroke(); c.globalAlpha = 1
    }
    c.lineWidth = curve.id === this.selected ? 3.25 : 2.6
    if (curve.dashed) c.setLineDash([9, 7])
    c.stroke()
    c.setLineDash([])
  }

  drawEndpoints(c, p) {
    for (const closed of [false, true]) {
      for (const curve of this.curves) {
        for (const end of curve.endpoints || []) {
          if ((end.closed === true) !== closed || !Number.isFinite(end.x) || !Number.isFinite(end.y)) continue
          const x = this.sx(end.x), y = this.sy(end.y)
          if (!this.visible(x, y)) continue
          c.beginPath()
          c.arc(x, y, 5.5, 0, Math.PI * 2)
          const color = curveColor(this.theme, curve.color)
          c.fillStyle = closed ? color : p.bg
          c.fill()
          c.lineWidth = 2
          c.strokeStyle = color
          c.stroke()
        }
      }
    }
  }

  pill(c, p, label, x, y, color, placed, style = null) {
    const size = style?.size === 'small' ? 11 : style?.size === 'large' ? 16 : 12.5
    c.font = '600 ' + size + 'px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
    const measured = Math.ceil(c.measureText(label).width) + 20
    const w = style ? Math.min(measured, Math.max(22, this.w - 12)) : measured
    const h = style ? Math.max(26, Math.ceil(size * 2)) : 26
    const spots = [[x - w / 2, y - h - 12], [x - w / 2, y + 12], [x + 12, y - h / 2], [x - w - 12, y - h / 2], [x + 8, y - h - 10], [x - w - 8, y - h - 10], [x + 8, y + 10], [x - w - 8, y + 10]]
    const preferred = ['above', 'below', 'right', 'left'].indexOf(style?.position)
    if (preferred > 0) spots.unshift(spots.splice(preferred, 1)[0])
    let best = null
    for (const [sx, sy] of spots) {
      const r = { x: Math.min(Math.max(sx, 6), this.w - w - 6), y: Math.min(Math.max(sy, 6), this.h - h - 6), w, h }
      const hit = placed.some(o => r.x < o.x + o.w + 4 && o.x < r.x + r.w + 4 && r.y < o.y + o.h + 4 && o.y < r.y + r.h + 4)
      if (!hit) { best = r; break }
      if (!best) best = r
    }
    placed.push(best)
    c.save()
    c.shadowColor = this.theme === 'dark' ? 'rgba(0,0,0,0.45)' : 'rgba(20,30,50,0.14)'
    c.shadowBlur = 8
    c.shadowOffsetY = 2
    c.beginPath(); c.roundRect(best.x, best.y, w, h, 13)
    c.fillStyle = p.pill; c.fill()
    c.restore()
    c.lineWidth = 1.25; c.strokeStyle = color || p.pillBorder; c.stroke()
    c.fillStyle = p.pillText; c.textAlign = 'center'; c.textBaseline = 'middle'
    if (style) c.fillText(label, best.x + w / 2, best.y + h / 2 + 0.5, w - 12)
    else c.fillText(label, best.x + w / 2, best.y + h / 2 + 0.5)
  }

  dot(c, p, x, y, color, closed = true, r = 5.5) {
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2)
    c.fillStyle = closed ? color : p.bg; c.fill()
    c.lineWidth = 2.25; c.strokeStyle = closed ? p.bg : color; c.stroke()
  }

  visible(x, y) { return x > -8 && y > -8 && x < this.w + 8 && y < this.h + 8 }

  drawPins(c, p) {
    const placed = []
    for (const pin of this.pins) {
      const owner = pin.rowIds
        ? pin.rowIds.map(id => this.curves.find(curve => curve.id === id)).find(Boolean)
        : this.curves[0]
      if (pin.rowIds && !owner) continue
      const color = curveColor(this.theme, owner?.color ?? 0)
      const x = this.sx(pin.x), y = this.sy(pin.y)
      if (!this.visible(x, y)) continue
      this.dot(c, p, x, y, color, pin.closed !== false, 6)
      this.pill(c, p, mathPlain(pin.label), x, y, color, placed)
    }
    this.placed = placed
  }

  drawPointLabels(c, p) {
    const placed = this.placed || []
    for (const curve of this.curves) {
      const style = curve.pointStyle
      if (curve.kind !== 'point' || style?.visibility !== 'always' || !style.text.trim()) continue
      const color = curveColor(this.theme, curve.color)
      for (const [wx, wy] of curve.segments) {
        const x = this.sx(wx), y = this.sy(wy)
        if (this.visible(x, y)) this.pill(c, p, style.text, x, y, color, placed, style)
      }
    }
  }

  drawPois(c, p) {
    for (const q of this.pois) {
      const x = this.sx(q.x), y = this.sy(q.y)
      if (!this.visible(x, y)) continue
      this.dot(c, p, x, y, p.axis, true, 4.5)
    }
  }

  drawHover(c, p) {
    const h = this.hover
    const x = this.sx(h.x), y = this.sy(h.y)
    const color = curveColor(this.theme, h.color)
    this.dot(c, p, x, y, color, true, 6)
    this.pill(c, p, '(' + fmt(h.x, 3) + ', ' + fmt(h.y, 3) + ')', x, y, color, (this.placed || []).slice())
  }

  pointByKey(ref) {
    if (!ref) return null
    const curve = this.curves.find(value => value.kind === 'point' && value.id === ref.id)
    if (!curve) return null
    const index = curve.pointKeys ? curve.pointKeys.indexOf(ref.key) : ref.key
    const pair = curve.segments[index]
    return pair ? { curve, x: pair[0], y: pair[1] } : null
  }

  drawInspectedPoints(c, p) {
    const pinned = this.pointSelected, hovered = this.pointHover
    const same = pinned && hovered && pinned.id === hovered.id && pinned.key === hovered.key
    for (const ref of [pinned, ...(same ? [] : [hovered])]) {
      const point = this.pointByKey(ref)
      if (!point) continue
      const { curve, x: wx, y: wy } = point
      const x = this.sx(wx), y = this.sy(wy)
      if (!this.visible(x, y)) continue
      const color = curveColor(this.theme, curve.color), style = curve.pointStyle
      const coords = '(' + fmt(wx, 3) + ', ' + fmt(wy, 3) + ')'
      const label = style?.visibility === 'inspect' ? style.text.trim() : ''
      this.dot(c, p, x, y, color, true, 6.5)
      this.pill(c, p, label ? label + '  ' + coords : coords, x, y, color, this.placed || [], style)
    }
  }

  hitPoint(px, py, radius = 10) {
    let best = null, distance = radius * radius
    // Later rows paint on top; use that order for overlapping points.
    for (let i = this.curves.length - 1; i >= 0; i--) {
      const curve = this.curves[i]
      if (curve.kind !== 'point') continue
      for (const [index, [x, y]] of curve.segments.entries()) {
        const d = (this.sx(x) - px) ** 2 + (this.sy(y) - py) ** 2
        if (d >= distance) continue
        distance = d
        best = { id: curve.id, key: curve.pointKeys?.[index] ?? index }
      }
    }
    return best
  }

  // Nearest point on any curve within radius pixels.
  hit(px, py, radius = 10) {
    let best = null, bestD = radius * radius
    for (const curve of this.curves) {
      if (curve.kind === 'point') continue
      for (const seg of curve.segments) {
        for (let i = 0; i < seg.length; i += 2) {
          const ax = this.sx(seg[i]), ay = this.sy(seg[i + 1])
          const j = i + 2 < seg.length ? i + 2 : i
          const bx = this.sx(seg[j]), by = this.sy(seg[j + 1])
          const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy
          const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0
          const qx = ax + t * dx, qy = ay + t * dy
          const d = (qx - px) ** 2 + (qy - py) ** 2
          if (d < bestD) { bestD = d; best = { curve, x: this.wx(qx), y: this.wy(qy), color: curve.color } }
        }
      }
    }
    return best
  }

  hitPoi(px, py, radius = 10) {
    return this.pois.find(q => Math.hypot(this.sx(q.x) - px, this.sy(q.y) - py) <= radius) || null
  }
}

// Draws the Screen buffer onto an offscreen canvas, white-on-black.
// The CRT shader later tints it (amber / green / white phosphor).
// Box-drawing and shade characters are drawn by hand so lines join
// perfectly whatever font is in use.

import { COLS, ROWS, ATTR } from './Screen.js'

export const CELL_W = 8
export const CELL_H = 16
export const SCALE = 2
export const TEX_W = COLS * CELL_W * SCALE // 1280
export const TEX_H = ROWS * CELL_H * SCALE // 800

const INK = {
  normal: '#b4b4b4',
  bright: '#ffffff',
  dim: '#6a6a6a',
  reverseBg: '#c8c8c8',
  reverseInk: '#000000',
}

// [up, right, down, left] - 1 single line, 2 double line
const LINES = {
  '─': [0, 1, 0, 1],
  '│': [1, 0, 1, 0],
  '┌': [0, 1, 1, 0],
  '┐': [0, 0, 1, 1],
  '└': [1, 1, 0, 0],
  '┘': [1, 0, 0, 1],
  '├': [1, 1, 1, 0],
  '┤': [1, 0, 1, 1],
  '┬': [0, 1, 1, 1],
  '┴': [1, 1, 0, 1],
  '┼': [1, 1, 1, 1],
  '═': [0, 2, 0, 2],
  '║': [2, 0, 2, 0],
}

const SHADES = { '░': 0.25, '▒': 0.5, '▓': 0.75 }

export class TextRenderer {
  constructor(fontStack) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = TEX_W
    this.canvas.height = TEX_H
    this.ctx = this.canvas.getContext('2d')
    this.fontStack = fontStack
    this.measure()
  }

  measure() {
    const ctx = this.ctx
    this.cw = CELL_W * SCALE
    this.ch = CELL_H * SCALE
    this.fontSize = this.ch
    ctx.font = `${this.fontSize}px ${this.fontStack}`
    const advance = ctx.measureText('M').width || this.cw
    this.xScale = this.cw / advance
    const m = ctx.measureText('Mg')
    const ascent = m.actualBoundingBoxAscent || this.fontSize * 0.75
    const descent = m.actualBoundingBoxDescent || this.fontSize * 0.2
    // Centre the glyph box vertically in the cell
    this.baseline = Math.round((this.ch - (ascent + descent)) / 2 + ascent)
  }

  draw(screen) {
    const { ctx, cw, ch } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, TEX_W, TEX_H)
    ctx.font = `${this.fontSize}px ${this.fontStack}`
    ctx.textBaseline = 'alphabetic'

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x
        const c = screen.chars[i]
        const a = screen.attrs[i]
        const px = x * cw
        const py = y * ch

        let ink = INK.normal
        if (a & ATTR.BRIGHT) ink = INK.bright
        if (a & ATTR.DIM) ink = INK.dim
        if (a & ATTR.REVERSE) {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.fillStyle = a & ATTR.BRIGHT ? INK.bright : INK.reverseBg
          ctx.fillRect(px, py, cw, ch)
          ink = INK.reverseInk
        }

        if (c !== ' ') this.glyph(c, px, py, ink)

        if (a & ATTR.UNDERLINE) {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.fillStyle = ink
          ctx.fillRect(px, py + ch - 2 * SCALE, cw, SCALE)
        }
      }
    }

    // Underline cursor, PC style
    const cur = screen.cursor
    if (cur.visible && cur.blinkOn) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      const i = cur.y * COLS + cur.x
      ctx.fillStyle =
        screen.attrs[i] & ATTR.REVERSE ? INK.reverseInk : INK.bright
      ctx.fillRect(cur.x * cw, cur.y * ch + ch - 3 * SCALE, cw, 2 * SCALE)
    }
  }

  glyph(c, px, py, ink) {
    const { ctx, cw, ch } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = ink

    const lines = LINES[c]
    if (lines) return this.lines(lines, px, py)

    if (c === '█') return ctx.fillRect(px, py, cw, ch)
    if (c === '▀') return ctx.fillRect(px, py, cw, ch / 2)
    if (c === '▄') return ctx.fillRect(px, py + ch / 2, cw, ch / 2)
    if (c === '▌') return ctx.fillRect(px, py, cw / 2, ch)
    if (c === '▐') return ctx.fillRect(px + cw / 2, py, cw / 2, ch)

    const shade = SHADES[c]
    if (shade !== undefined) {
      for (let gy = 0; gy < CELL_H; gy++) {
        for (let gx = 0; gx < CELL_W; gx++) {
          const on =
            shade === 0.5
              ? (gx + gy) % 2 === 0
              : shade === 0.25
                ? gx % 2 === 0 && gy % 2 === 0
                : !(gx % 2 === 1 && gy % 2 === 1)
          if (on) ctx.fillRect(px + gx * SCALE, py + gy * SCALE, SCALE, SCALE)
        }
      }
      return
    }

    ctx.setTransform(this.xScale, 0, 0, 1, px, 0)
    ctx.fillText(c, 0, py + this.baseline)
  }

  lines([up, right, down, left], px, py) {
    const { ctx, cw, ch } = this
    const t = SCALE // line thickness
    const cx = px + cw / 2 - t / 2
    const cy = py + ch / 2 - t / 2
    const d = 2 * SCALE // gap for double lines

    const seg = (weight, draw) => {
      if (weight === 1) draw(0)
      if (weight === 2) {
        draw(-d)
        draw(d)
      }
    }
    seg(left, (o) => ctx.fillRect(px, cy + o, cw / 2 + t / 2, t))
    seg(right, (o) => ctx.fillRect(cx, cy + o, cw / 2 + t / 2, t))
    seg(up, (o) => ctx.fillRect(cx + o, py, t, ch / 2 + t / 2))
    seg(down, (o) => ctx.fillRect(cx + o, cy, t, ch / 2 + t / 2))
  }
}

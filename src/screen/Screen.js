// The 80x25 text screen - a character + attribute buffer, just like
// the video memory of a 1987 PC in text mode.

export const COLS = 80
export const ROWS = 25

export const ATTR = {
  NORMAL: 0,
  BRIGHT: 1,
  REVERSE: 2,
  UNDERLINE: 4,
  DIM: 8,
}

export class Screen {
  constructor() {
    this.chars = new Array(COLS * ROWS).fill(' ')
    this.attrs = new Uint8Array(COLS * ROWS)
    this.cursor = { x: 0, y: 0, visible: true, blinkOn: true }
    this.dirty = true
  }

  clear() {
    this.chars.fill(' ')
    this.attrs.fill(ATTR.NORMAL)
    this.dirty = true
  }

  clearLine(y, attr = ATTR.NORMAL) {
    this.fill(0, y, COLS, ' ', attr)
  }

  put(x, y, text, attr = ATTR.NORMAL) {
    if (y < 0 || y >= ROWS) return
    const s = String(text)
    for (let i = 0; i < s.length; i++) {
      const cx = x + i
      if (cx < 0) continue
      if (cx >= COLS) break
      this.chars[y * COLS + cx] = s[i]
      this.attrs[y * COLS + cx] = attr
    }
    this.dirty = true
  }

  fill(x, y, width, ch = ' ', attr = ATTR.NORMAL) {
    this.put(x, y, ch.repeat(Math.max(0, width)), attr)
  }

  center(y, text, attr = ATTR.NORMAL) {
    this.put(Math.floor((COLS - text.length) / 2), y, text, attr)
  }

  // Draws text with a highlighted command letter, e.g. '~D~  open a document'
  // Characters between ~ marks are BRIGHT, the rest NORMAL.
  putMarked(x, y, text, normal = ATTR.NORMAL, bright = ATTR.BRIGHT) {
    let cx = x
    let hi = false
    for (const ch of text) {
      if (ch === '~') {
        hi = !hi
        continue
      }
      this.put(cx++, y, ch, hi ? bright : normal)
    }
  }

  box(x, y, w, h, attr = ATTR.NORMAL) {
    this.put(x, y, '┌' + '─'.repeat(w - 2) + '┐', attr)
    for (let i = 1; i < h - 1; i++) {
      this.put(x, y + i, '│', attr)
      this.put(x + w - 1, y + i, '│', attr)
    }
    this.put(x, y + h - 1, '└' + '─'.repeat(w - 2) + '┘', attr)
  }

  setCursor(x, y, visible = true) {
    this.cursor.x = x
    this.cursor.y = y
    this.cursor.visible = visible
    this.dirty = true
  }

  hideCursor() {
    this.cursor.visible = false
    this.dirty = true
  }
}

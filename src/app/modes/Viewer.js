// Phase 1 stand-in for the editor: shows a document read-only with the
// real editing screen furniture (status line, ruler, flag column).
// Phase 2 replaces this with the full editor.

import { ATTR, COLS } from '../../screen/Screen.js'
import { decodeDocument } from '../wsformat.js'
import { OpeningMenu } from './OpeningMenu.js'

const TEXT_TOP = 3
const TEXT_ROWS = 25 - TEXT_TOP
const RIGHT_MARGIN = 65

export class Viewer {
  constructor(app, { drive, name, kind, bytes }) {
    this.app = app
    this.drive = drive
    this.name = name
    this.kind = kind
    this.lines = decodeDocument(bytes)
    this.top = 0
    this.row = 0
    this.prefix = null
  }

  handleKey(key) {
    if (this.prefix === '^K') {
      this.prefix = null
      const k = key.replace(/^\^/, '').toUpperCase()
      if (k === 'Q' || k === 'D' || k === 'X') this.close()
      return
    }

    if (key === '^K') {
      this.prefix = '^K'
      return
    }
    if (key === 'ESC') return this.close()

    const page = TEXT_ROWS - 1
    const moves = {
      '^E': () => this.cursor(-1),
      UP: () => this.cursor(-1),
      '^X': () => this.cursor(1),
      DOWN: () => this.cursor(1),
      '^W': () => this.scroll(-1),
      '^Z': () => this.scroll(1),
      '^R': () => this.scroll(-page),
      PGUP: () => this.scroll(-page),
      '^C': () => this.scroll(page),
      PGDN: () => this.scroll(page),
    }
    moves[key]?.()
  }

  close() {
    this.app.setMode(new OpeningMenu(this.app))
  }

  get lineNo() {
    return this.top + this.row
  }

  cursor(dy) {
    const target = Math.max(
      0,
      Math.min(this.lines.length - 1, this.lineNo + dy),
    )
    if (target < this.top) this.top = target
    if (target >= this.top + TEXT_ROWS) this.top = target - TEXT_ROWS + 1
    this.row = target - this.top
  }

  scroll(dy) {
    const maxTop = Math.max(0, this.lines.length - TEXT_ROWS)
    const line = this.lineNo
    this.top = Math.max(0, Math.min(maxTop, this.top + dy))
    this.row = Math.max(0, Math.min(TEXT_ROWS - 1, line + dy - this.top))
    this.row = Math.min(this.row, this.lines.length - 1 - this.top)
  }

  render(screen) {
    // Status line - best guess at the 1987 layout
    const pageNo = Math.floor(this.lineNo / 55) + 1
    const lineOnPage = (this.lineNo % 55) + 1
    const status =
      (this.prefix ?? '  ').padEnd(3) +
      `${this.drive}:${this.name}`.padEnd(17) +
      `P${pageNo}`.padEnd(5) +
      `L${lineOnPage}`.padEnd(6) +
      'C1'.padEnd(6) +
      'Read only'
    screen.put(0, 0, status, ATTR.BRIGHT)

    screen.put(
      0,
      1,
      ' Phase 1 viewer.  ^E ^X move   ^R ^C screen   ^W ^Z scroll   ^KQ or Esc to leave',
      ATTR.DIM,
    )

    // Ruler: L = left margin, ! = tab stop, R = right margin
    let ruler = 'L'
    for (let c = 1; c < RIGHT_MARGIN - 1; c++) ruler += c % 5 === 0 ? '!' : '-'
    ruler += 'R'
    screen.put(0, 2, ruler)

    for (let r = 0; r < TEXT_ROWS; r++) {
      const i = this.top + r
      const line = this.lines[i]
      const y = TEXT_TOP + r
      if (!line) {
        // Flag column: '.' marks rows beyond the end of the file (best guess)
        screen.put(COLS - 1, y, '.', ATTR.DIM)
        continue
      }
      this.drawLine(screen, y, line.text)
      if (line.hard) screen.put(COLS - 1, y, '<', ATTR.DIM)
      if (line.text.startsWith('.')) screen.put(COLS - 1, y, ':', ATTR.DIM)
    }

    screen.setCursor(0, TEXT_TOP + this.row)
  }

  // Print control codes (^B bold, ^S underline...) show highlighted
  drawLine(screen, y, text) {
    const visible = text.slice(0, COLS - 1)
    let x = 0
    for (let i = 0; i < visible.length; i++) {
      const ch = visible[i]
      const isCode = ch === '^' && /[@-_]/.test(visible[i + 1] ?? '')
      if (isCode) {
        screen.put(x++, y, ch, ATTR.REVERSE)
        screen.put(x++, y, visible[++i], ATTR.REVERSE)
      } else {
        screen.put(x++, y, ch)
      }
    }
  }
}

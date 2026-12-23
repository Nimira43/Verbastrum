// Page preview: each printed page shown on the screen, line for line, with
// the print effects drawn as screen attributes:
//   bold & double strike = bright   underline = underlined
//   italic & strike-out = dim
// The paper's top and bottom edges are drawn so you can see where the
// page starts and stops.

import { ATTR, COLS, ROWS } from '../../screen/Screen.js'
import { FX } from '../../print/pages.js'
import { Dialog } from '../Dialog.js'
import { sendPages } from '../printing.js'

const TOP = 2
const VIEW = ROWS - TOP

export class Preview {
  constructor(app, { pages, drive, name, back }) {
    this.app = app
    this.pages = pages
    this.drive = drive
    this.name = name
    this.back = back
    this.index = 0
    this.scroll = 0
    this.dialog = new Dialog(
      () => app.redraw(),
      () => app.state.helpLevel,
    )
    this.busy = false
  }

  get page() {
    return this.pages[this.index]
  }

  // The page plus a paper edge above and below
  get virtualRows() {
    return this.page.rows.length + 2
  }

  handleKey(key) {
    if (this.dialog.open) return this.dialog.handleKey(key)
    if (this.busy) return
    const maxScroll = Math.max(0, this.virtualRows - VIEW)
    const k = key.length === 1 ? key.toUpperCase() : key

    switch (k) {
      case 'ESC':
      case 'Q':
        this.app.setMode(this.back)
        return
      case 'PGDN':
      case '^C':
      case 'N':
        if (this.index < this.pages.length - 1) {
          this.index++
          this.scroll = 0
        }
        return
      case 'PGUP':
      case '^R':
        if (this.index > 0) {
          this.index--
          this.scroll = 0
        }
        return
      case 'DOWN':
      case '^X':
      case '^Z':
        this.scroll = Math.min(maxScroll, this.scroll + 1)
        return
      case 'UP':
      case '^E':
      case '^W':
        this.scroll = Math.max(0, this.scroll - 1)
        return
      case ' ':
        this.scroll = Math.min(maxScroll, this.scroll + VIEW - 2)
        return
      case 'HOME':
        this.scroll = 0
        return
      case 'END':
        this.scroll = maxScroll
        return
      case 'P':
        return this.print()
    }
  }

  async print() {
    this.busy = true
    try {
      const ctx = { app: this.app, dialog: this.dialog, back: this }
      await sendPages(ctx, this.pages, {
        dest: 'P',
        drive: this.drive,
        name: this.name,
      })
    } finally {
      this.busy = false
      this.app.redraw()
    }
  }

  render(screen) {
    const total = this.pages.length
    const head =
      ` PREVIEW  ${this.drive}:${this.name}`.padEnd(30) +
      `Page ${this.page.number}  (${this.index + 1} of ${total})`
    screen.put(0, 0, head, ATTR.BRIGHT)
    screen.put(
      0,
      1,
      ' PgUp PgDn page   ^E ^X scroll   Space next screen   P print   Esc back',
      ATTR.DIM,
    )

    for (let r = 0; r < VIEW; r++) {
      const v = this.scroll + r
      const y = TOP + r
      if (v === 0) {
        screen.fill(0, y, COLS, '▄', ATTR.DIM)
        continue
      }
      if (v === this.virtualRows - 1) {
        screen.fill(0, y, COLS, '▀', ATTR.DIM)
        continue
      }
      if (v >= this.virtualRows) continue
      const cells = this.page.rows[v - 1]
      cells.slice(0, COLS).forEach((c, x) => {
        let attr = ATTR.NORMAL
        if (c.s & (FX.BOLD | FX.DOUBLE)) attr |= ATTR.BRIGHT
        if (c.s & FX.UNDER) attr |= ATTR.UNDERLINE
        if (c.s & (FX.ITALIC | FX.STRIKE) && !(attr & ATTR.BRIGHT))
          attr |= ATTR.DIM
        screen.put(x, y, c.ch, attr)
      })
    }

    if (this.dialog.open) {
      for (let y = 1; y <= 4; y++) screen.clearLine(y)
      screen.fill(0, 5, COLS, '─')
      this.dialog.render(screen, 0)
    } else {
      screen.hideCursor()
    }
  }
}

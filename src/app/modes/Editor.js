// The editor. Phase 2: cursor movement, typing, word wrap, ^B reform,
// deletes and unerase, page-break lines, and the ^K save commands.
// Phase 3 adds the menus above the ruler and the rest of ^Q / ^O.

import { ATTR, COLS, ROWS } from '../../screen/Screen.js'
import { Dialog } from '../Dialog.js'
import { decodeDocument, encodeDocument, isStorable } from '../wsformat.js'
import {
  Document,
  TAB_WIDTH,
  visualCol,
  colFromVisual,
} from '../../editor/Document.js'
import { OpeningMenu } from './OpeningMenu.js'
import { DosPrompt } from './DosPrompt.js'

const STATUS_ROW = 0
const RULER_ROW = 1
const TEXT_TOP = 2
const TEXT_ROWS = ROWS - TEXT_TOP
const TEXT_W = COLS - 1 // last column is the flag column
const FLAG_COL = COLS - 1
const PAGE_LINES = 55 // 66-line page less top and bottom margins (best guess)
const HSCROLL_STEP = 20

export class Editor {
  constructor(app, { drive, name, kind, bytes, isNew = false }) {
    this.app = app
    this.drive = drive
    this.name = name
    this.kind = kind
    this.isNew = isNew
    this.doc = new Document(decodeDocument(bytes), {
      wrap: kind === 'document',
    })
    this.cur = { line: 0, col: 0 }
    this.goal = null // remembered visual column for up/down
    this.top = 0 // first display row on screen
    this.hs = 0 // horizontal scroll
    this.insert = true
    this.prefix = null
    this.unerase = ''
    this.dialog = new Dialog(() => app.redraw())
    this.busy = false
  }

  get paged() {
    return this.kind === 'document'
  }

  // ---------- display rows (lines plus page-break rows) ----------

  rowOf(line) {
    return this.paged ? line + Math.floor(line / PAGE_LINES) : line
  }

  rowInfo(r) {
    if (!this.paged) return { line: r }
    const block = Math.floor(r / (PAGE_LINES + 1))
    const within = r % (PAGE_LINES + 1)
    if (within === PAGE_LINES) return { pageBreak: block + 2 }
    return { line: block * PAGE_LINES + within }
  }

  get totalRows() {
    return this.rowOf(this.doc.count - 1) + 1
  }

  // ---------- keys ----------

  handleKey(key) {
    if (this.dialog.open) return this.dialog.handleKey(key)
    if (this.busy) return

    if (this.prefix) {
      const p = this.prefix
      this.prefix = null
      if (key === 'ESC') return
      const k =
        key.length === 1
          ? key.toUpperCase()
          : key === 'BKSP' || key === 'DEL'
            ? 'BKSP'
            : key.replace(/^\^/, '')
      if (p === '^K') this.kPrefix(k)
      if (p === '^Q') this.qPrefix(k)
      // ^O and ^P arrive in later phases - the keypress is swallowed
      this.afterMove()
      return
    }

    if (['^K', '^Q', '^O', '^P'].includes(key)) {
      this.prefix = key
      return
    }

    const vertical = ['^E', 'UP', '^X', 'DOWN', '^R', 'PGUP', '^C', 'PGDN']
    if (!vertical.includes(key)) this.goal = null

    const doc = this.doc
    const edit = (result) => {
      this.cur = result.cur
      if (result.removed && result.removed !== '\n')
        this.unerase = result.removed
    }

    switch (key) {
      case '^E':
      case 'UP':
        this.moveLines(-1)
        break
      case '^X':
      case 'DOWN':
        this.moveLines(1)
        break
      case '^S':
      case 'LEFT':
        this.left()
        break
      case '^D':
      case 'RIGHT':
        this.right()
        break
      case '^A':
        this.wordLeft()
        break
      case '^F':
        this.wordRight()
        break
      case '^R':
      case 'PGUP':
        this.screenMove(-1)
        break
      case '^C':
      case 'PGDN':
        this.screenMove(1)
        break
      case '^W':
        this.scroll(-1)
        break
      case '^Z':
        this.scroll(1)
        break
      case 'HOME':
        this.cur.col = 0
        break
      case 'END':
        this.cur.col = doc.text(this.cur.line).length
        break
      case '^V':
      case 'INS':
        this.insert = !this.insert
        break
      case 'ENTER':
      case '^M':
        this.cur = doc.splitLine(this.cur)
        break
      case '^N':
        doc.splitLine(this.cur)
        break
      case 'BKSP':
      case '^H':
        edit(doc.deleteLeft(this.cur))
        break
      case 'DEL':
      case '^G':
        edit(doc.deleteChar(this.cur))
        break
      case '^T':
        edit(doc.deleteWord(this.cur))
        break
      case '^Y':
        edit(doc.deleteLine(this.cur))
        break
      case '^U':
        if (this.unerase) this.cur = doc.insertString(this.cur, this.unerase)
        break
      case '^B':
        this.cur = doc.reform(this.cur)
        break
      case 'TAB':
      case '^I':
        this.tab()
        break
      default:
        if (key.length === 1 && isStorable(key)) {
          this.cur = doc.typeChar(this.cur, key, !this.insert)
        }
    }
    this.afterMove()
  }

  kPrefix(k) {
    if (k === 'S') this.run(() => this.save('resume'))
    else if (k === 'D') this.run(() => this.save('done'))
    else if (k === 'X') this.run(() => this.save('exit'))
    else if (k === 'Q') this.run(() => this.abandon())
  }

  qPrefix(k) {
    const doc = this.doc
    const edit = (result) => {
      this.cur = result.cur
      if (result.removed) this.unerase = result.removed
    }
    switch (k) {
      case 'S':
        this.cur.col = 0
        break
      case 'D':
        this.cur.col = doc.text(this.cur.line).length
        break
      case 'E':
        this.toScreenEdge(-1)
        break
      case 'X':
        this.toScreenEdge(1)
        break
      case 'R':
        this.cur = { line: 0, col: 0 }
        break
      case 'C': {
        const last = doc.count - 1
        this.cur = { line: last, col: doc.text(last).length }
        break
      }
      case 'Y':
        edit(doc.deleteToEnd(this.cur))
        break
      case 'BKSP':
      case 'H':
        edit(doc.deleteToStart(this.cur))
        break
    }
  }

  // ---------- movement ----------

  clampCol() {
    this.cur.col = Math.min(this.cur.col, this.doc.text(this.cur.line).length)
  }

  moveLines(n) {
    const text = this.doc.text(this.cur.line)
    if (this.goal === null) this.goal = visualCol(text, this.cur.col)
    const line = Math.max(0, Math.min(this.doc.count - 1, this.cur.line + n))
    this.cur = { line, col: colFromVisual(this.doc.text(line), this.goal) }
  }

  left() {
    if (this.cur.col > 0) this.cur.col--
    else if (this.cur.line > 0) {
      this.cur.line--
      this.cur.col = this.doc.text(this.cur.line).length
    }
  }

  right() {
    if (this.cur.col < this.doc.text(this.cur.line).length) this.cur.col++
    else if (this.cur.line < this.doc.count - 1) {
      this.cur = { line: this.cur.line + 1, col: 0 }
    }
  }

  wordRight() {
    const doc = this.doc
    let { line, col } = this.cur
    let t = doc.text(line)
    while (col < t.length && t[col] !== ' ') col++
    while (true) {
      while (col < t.length && t[col] === ' ') col++
      if (col < t.length || line >= doc.count - 1) break
      line++
      col = 0
      t = doc.text(line)
    }
    this.cur = { line, col }
  }

  wordLeft() {
    const doc = this.doc
    let { line, col } = this.cur
    let t = doc.text(line)
    while (true) {
      while (col > 0 && t[col - 1] === ' ') col--
      if (col > 0 || line === 0) break
      line--
      t = doc.text(line)
      col = t.length
    }
    while (col > 0 && t[col - 1] !== ' ') col--
    this.cur = { line, col }
  }

  screenMove(dir) {
    const n = TEXT_ROWS - 1
    this.moveLines(dir * n)
    this.top = Math.max(0, Math.min(this.totalRows - 1, this.top + dir * n))
  }

  scroll(dir) {
    const maxTop = Math.max(0, this.totalRows - 1)
    const top = Math.max(0, Math.min(maxTop, this.top + dir))
    if (top === this.top) return
    this.top = top
    const row = this.rowOf(this.cur.line)
    if (row < this.top) this.moveLines(1)
    if (row > this.top + TEXT_ROWS - 1) this.moveLines(-1)
  }

  toScreenEdge(dir) {
    let r = dir < 0 ? this.top : this.top + TEXT_ROWS - 1
    r = Math.min(r, this.totalRows - 1)
    let info = this.rowInfo(r)
    if (info.pageBreak) info = this.rowInfo(r - dir)
    const line = Math.min(info.line, this.doc.count - 1)
    this.cur = { line, col: this.cur.col }
    this.clampCol()
  }

  tab() {
    const text = this.doc.text(this.cur.line)
    const v = visualCol(text, this.cur.col)
    const n = TAB_WIDTH - (v % TAB_WIDTH)
    if (this.insert || this.cur.col >= text.length) {
      for (let i = 0; i < n; i++) {
        this.cur = this.doc.typeChar(this.cur, ' ', !this.insert)
      }
    } else {
      this.cur.col = Math.min(text.length, this.cur.col + n)
    }
  }

  afterMove() {
    this.clampCol()
    const row = this.rowOf(this.cur.line)
    if (row < this.top) this.top = row
    if (row > this.top + TEXT_ROWS - 1) this.top = row - TEXT_ROWS + 1

    const v = visualCol(this.doc.text(this.cur.line), this.cur.col)
    while (v >= this.hs + TEXT_W) this.hs += HSCROLL_STEP
    while (v < this.hs) this.hs = Math.max(0, this.hs - HSCROLL_STEP)
  }

  // ---------- files ----------

  async run(fn) {
    this.busy = true
    try {
      await fn()
    } catch (err) {
      await this.dialog.message(`Disk error: ${err.message ?? err}`)
    } finally {
      this.busy = false
      this.app.redraw()
    }
  }

  async save(then) {
    const { fs } = this.app
    const { drive, name } = this

    // Keep the previous version as NAME.BAK, as the old programs did
    if (await fs.exists(drive, name)) {
      const base = name.split('.')[0]
      const bak = `${base}.BAK`
      if (bak !== name) await fs.copy(drive, name, drive, bak)
    }
    await fs.write(drive, name, encodeDocument(this.doc.lines, this.kind))
    this.doc.dirty = false
    this.isNew = false

    if (then === 'done') this.app.setMode(new OpeningMenu(this.app))
    if (then === 'exit') this.app.setMode(new DosPrompt(this.app))
  }

  async abandon() {
    if (this.doc.dirty) {
      const ok = await this.dialog.confirm(
        `Abandon changes to ${this.drive}:${this.name}?`,
      )
      if (!ok) return
    }
    this.app.setMode(new OpeningMenu(this.app))
  }

  // ---------- drawing ----------

  render(screen) {
    this.renderStatus(screen)
    this.renderRuler(screen)
    this.renderText(screen)
    if (this.dialog.open) {
      // Prompts take over the top of the screen; the text stays visible below
      for (let y = 1; y <= 7; y++) screen.clearLine(y)
      screen.fill(0, 8, COLS, '─')
      screen.hideCursor()
      this.dialog.render(screen, STATUS_ROW)
    }
  }

  renderStatus(screen) {
    const { line, col } = this.cur
    const v = visualCol(this.doc.text(line), col)
    const page = Math.floor(line / PAGE_LINES) + 1
    const lineNo = this.paged ? (line % PAGE_LINES) + 1 : line + 1
    // Layout is a best guess at the 1987 status line
    const s =
      (this.prefix ?? '').padEnd(3) +
      `${this.drive}:${this.name}`.padEnd(16) +
      (this.paged ? `P${page}`.padEnd(6) : ''.padEnd(6)) +
      `L${lineNo}`.padEnd(7) +
      `C${v + 1}`.padEnd(7) +
      (this.insert ? 'Insert' : '')
    screen.put(0, STATUS_ROW, s, ATTR.BRIGHT)
  }

  renderRuler(screen) {
    const right = this.doc.right
    let ruler = ''
    for (let x = 0; x < TEXT_W; x++) {
      const v = this.hs + x
      if (!this.doc.wrap) ruler += v % TAB_WIDTH === 0 ? '!' : '-'
      else if (v === 0) ruler += 'L'
      else if (v === right - 1) ruler += 'R'
      else if (v < right - 1) ruler += v % TAB_WIDTH === 0 ? '!' : '-'
      else ruler += ' '
    }
    screen.put(0, RULER_ROW, ruler)
  }

  renderText(screen) {
    for (let r = 0; r < TEXT_ROWS; r++) {
      const y = TEXT_TOP + r
      const info = this.rowInfo(this.top + r)

      if (info.pageBreak) {
        screen.fill(0, y, TEXT_W, '-', ATTR.DIM)
        screen.put(FLAG_COL, y, 'P', ATTR.DIM)
        continue
      }
      if (info.line >= this.doc.count) continue

      const line = this.doc.lines[info.line]
      this.drawLine(screen, y, line.text)
      let flag = line.hard ? '<' : ' '
      if (line.text.startsWith('.') && this.doc.wrap) flag = ':'
      screen.put(FLAG_COL, y, flag, ATTR.DIM)
    }

    const v = visualCol(this.doc.text(this.cur.line), this.cur.col)
    screen.setCursor(
      v - this.hs,
      TEXT_TOP + this.rowOf(this.cur.line) - this.top,
    )
  }

  // Print control codes (^B bold, ^S underline...) show highlighted
  drawLine(screen, y, text) {
    let v = 0
    for (const ch of text) {
      const cells =
        ch < ' ' ? ['^', String.fromCharCode(ch.charCodeAt(0) + 64)] : [ch]
      const attr = ch < ' ' ? ATTR.REVERSE : ATTR.NORMAL
      for (const c of cells) {
        const x = v - this.hs
        if (x >= 0 && x < TEXT_W) screen.put(x, y, c, attr)
        v++
      }
      if (v - this.hs >= TEXT_W) break
    }
  }
}

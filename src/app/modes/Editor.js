// The editor.
// Phase 2: cursor movement, typing, word wrap, ^B reform, deletes, unerase,
//          page-break lines, ^K save commands.
// Phase 3: main menu and prefix menus with help levels, find & replace,
//          ^O right margin / centre / ruler / wrap, ^P print codes, ^J help.

import { ATTR, COLS, ROWS } from '../../screen/Screen.js'
import { Dialog } from '../Dialog.js'
import { decodeDocument, encodeDocument, isStorable } from '../wsformat.js'
import {
  Document,
  TAB_WIDTH,
  visualCol,
  colFromVisual,
  cmpPos,
  linesToString,
  stringToLines,
  setCodeWidth,
  SOFT_SPACE,
} from '../../editor/Document.js'
import { paginate, dotCommand, KNOWN_DOTS } from '../../editor/layout.js'
import {
  askFile,
  changeDrive,
  copyFile,
  deleteFile,
  renameFile,
} from '../fileCommands.js'
import {
  MAIN_MENU,
  PREFIX_MENUS,
  PRINT_CODES,
  drawMenu,
  menuHeight,
} from '../menus.js'
import { EDITOR_HELP } from '../helpPages.js'
import { OpeningMenu } from './OpeningMenu.js'
import { DosPrompt } from './DosPrompt.js'
import { Preview } from './Preview.js'
import { printFlow } from '../printing.js'
import { buildPages } from '../../print/pages.js'
import {
  loadSpeller,
  isCorrect,
  suggest,
  ignore,
  addWord,
  wordsIn,
} from '../spell.js'
import { loadShorthand, saveShorthand, expandShorthand } from '../shorthand.js'

const STATUS_ROW = 0
const TEXT_W = COLS - 1 // last column is the flag column
const FLAG_COL = COLS - 1
const HSCROLL_STEP = 20
const MENU_DELAY = 900 // ms before a prefix menu pops up (best guess)
const MAIN_MENU_ROWS = menuHeight(MAIN_MENU) + 1 // + separator line

export class Editor {
  constructor(
    app,
    {
      drive,
      name,
      kind,
      bytes,
      isNew = false,
      isProtected = false,
      startSpell = false,
    },
  ) {
    this.isProtected = isProtected
    this.startSpell = startSpell
    this.app = app
    this.drive = drive
    this.name = name
    this.kind = kind
    this.isNew = isNew
    this.doc = new Document(decodeDocument(bytes), {
      wrap: kind === 'document',
    })
    this.cur = { line: 0, col: 0 }
    this.prevPos = null // for ^QP
    this.goal = null // remembered visual column for up/down
    this.top = 0 // first display row on screen
    this.hs = 0 // horizontal scroll
    this.insert = true
    this.showRuler = true
    this.prefix = null
    this.prefixAt = 0
    this.prefixShown = false
    this.unerase = ''
    this.lastFind = null
    this.highlight = null // { line, col, len } while asking about a match
    this.helpPage = null
    this.blockHidden = false
    this.showCodes = true
    setCodeWidth(2)
    this.columnMode = false
    this.dialog = new Dialog(
      () => app.redraw(),
      () => app.state.helpLevel,
    )
    this.busy = false
  }

  enter() {
    if (this.startSpell) {
      this.startSpell = false
      this.run(() => this.spellCheck('rest'))
    }
  }

  get paged() {
    return this.kind === 'document'
  }

  get helpLevel() {
    return this.app.state.helpLevel
  }

  // ---------- screen layout ----------

  get menuArea() {
    let rows = this.helpLevel === 3 ? MAIN_MENU_ROWS : 0
    if (this.dialog.open) rows = Math.max(rows, this.dialog.rows())
    return rows
  }

  get rulerRow() {
    return STATUS_ROW + 1 + this.menuArea
  }

  get textTop() {
    return this.rulerRow + (this.showRuler ? 1 : 0)
  }

  get textRows() {
    return ROWS - this.textTop
  }

  // ---------- display rows (lines plus page-break rows) ----------

  get layout() {
    return paginate(this.doc, this.paged)
  }

  rowOf(line) {
    return this.layout.rowOfLine[line] ?? line
  }

  rowInfo(r) {
    return this.layout.rows[r] ?? { line: this.doc.count + r }
  }

  get totalRows() {
    return this.layout.rows.length
  }

  // ---------- timing: pop the prefix menu up after a pause ----------

  tick(time) {
    if (
      this.prefix &&
      !this.prefixShown &&
      this.helpLevel >= 2 &&
      time - this.prefixAt >= MENU_DELAY
    ) {
      this.prefixShown = true
      return true
    }
    return false
  }

  // ---------- keys ----------

  handleKey(key) {
    if (this.helpPage) {
      this.helpPage = null
      return
    }
    if (this.dialog.open) return this.dialog.handleKey(key)
    if (this.busy) return

    if (this.prefix) {
      const p = this.prefix
      this.prefix = null
      this.prefixShown = false
      if (key === 'ESC') return
      if (p === 'ESC') {
        this.shorthand(key.length === 1 ? key.toUpperCase() : key)
        this.afterMove()
        return
      }
      const k =
        key.length === 1
          ? key.toUpperCase()
          : key === 'BKSP' || key === 'DEL'
            ? 'BKSP'
            : key.replace(/^\^/, '')
      if (p === '^K') this.kPrefix(k)
      if (p === '^Q') this.qPrefix(k)
      if (p === '^O') this.oPrefix(k)
      if (p === '^P') this.pPrefix(k)
      if (p === '^J') this.jPrefix(k)
      this.afterMove()
      return
    }

    if (PREFIX_MENUS[key] || key === 'ESC') {
      this.prefix = key
      this.prefixAt = performance.now()
      this.prefixShown = false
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
        if (this.unerase) doc.insertString(this.cur, this.unerase)
        break
      case '^B':
        this.cur = doc.reform(this.cur)
        break
      case '^L':
        if (this.lastFind) this.run(() => this.doFind(this.lastFind, false))
        break
      case 'TAB':
      case '^I':
        this.tab()
        break
      case 'F1':
        this.helpPage = EDITOR_HELP.M
        break
      default:
        if (key.length === 1 && isStorable(key)) {
          // The first character on an empty line starts at the left
          // margin - unless it's a full stop, which begins a dot command
          const { left } = doc.marginsAt(this.cur.line)
          if (
            this.paged &&
            doc.wrap &&
            left > 0 &&
            key !== '.' &&
            this.cur.col === 0 &&
            doc.text(this.cur.line) === ''
          ) {
            doc._insert(this.cur.line, 0, ' '.repeat(left))
            this.cur.col = left
          }
          this.cur = doc.typeChar(this.cur, key, !this.insert)
        }
    }
    this.afterMove()
  }

  kPrefix(k) {
    const marks = this.doc.marks
    if (/^[0-9]$/.test(k)) {
      // Same spot again removes the marker
      const m = marks[k]
      const here = this.cur
      marks[k] =
        m && m.line === here.line && m.col === here.col ? null : { ...here }
      return
    }
    switch (k) {
      case 'S':
        return this.run(() => this.save('resume'))
      case 'D':
        return this.run(() => this.save('done'))
      case 'X':
        return this.run(() => this.save('exit'))
      case 'Q':
        return this.run(() => this.abandon())
      case 'B':
        marks.B = { ...this.cur }
        this.blockHidden = false
        return
      case 'K':
        marks.K = { ...this.cur }
        this.blockHidden = false
        return
      case 'H':
        this.blockHidden = !this.blockHidden
        return
      case 'N':
        this.columnMode = !this.columnMode
        return
      case 'C':
        return this.run(() => this.blockCopy(false))
      case 'V':
        return this.run(() => this.blockCopy(true))
      case 'Y':
        return this.run(() => this.blockDelete())
      case 'W':
        return this.run(() => this.blockWrite())
      case 'R':
        return this.run(() => this.readFile())
      case 'O':
        return this.run(() => copyFile(this.fileCtx))
      case 'E':
        return this.run(() => renameFile(this.fileCtx))
      case 'J':
        return this.run(() => deleteFile(this.fileCtx))
      case 'L':
        return this.run(() => changeDrive(this.fileCtx))
      case 'P':
        return this.run(() =>
          printFlow(
            { app: this.app, dialog: this.dialog, back: this },
            {
              lines: this.doc.lines,
              drive: this.drive,
              name: this.name,
              paged: this.paged,
            },
          ),
        )
    }
  }

  get fileCtx() {
    return {
      app: this.app,
      dialog: this.dialog,
      protect: { drive: this.drive, name: this.name },
    }
  }

  // ---------- blocks ----------

  // The marked block, or null. Normal blocks run from <B> up to <K>.
  get block() {
    const { B, K } = this.doc.marks
    if (!B || !K) return null
    if (this.columnMode) {
      const b = this.doc.columnBounds()
      return b.right > b.left ? { column: true, ...b } : null
    }
    return cmpPos(B, K) < 0 ? { column: false, begin: B, end: K } : null
  }

  async needBlock() {
    const block = this.block
    if (!block) {
      await this.dialog.message(
        this.columnMode
          ? 'No column block marked. Use ^KB and ^KK at opposite corners.'
          : 'No block marked. Use ^KB at the start and ^KK at the end.',
      )
      return null
    }
    if (this.blockHidden) {
      await this.dialog.message('The block is hidden. Show it again with ^KH.')
      return null
    }
    return block
  }

  async blockCopy(move) {
    const block = await this.needBlock()
    if (!block) return
    const doc = this.doc
    const marks = doc.marks

    if (block.column) {
      const v = visualCol(doc.text(this.cur.line), this.cur.col)
      const inside =
        this.cur.line >= block.top &&
        this.cur.line <= block.bottom &&
        v >= block.left &&
        v < block.right
      if (move && inside) {
        return this.dialog.message("A block can't be moved inside itself.")
      }
      const rows = doc.extractColumn()
      // Removing first would shift the target, so remember it visually
      const target = { line: this.cur.line, v }
      if (move) doc.deleteColumn()
      const at = {
        line: target.line,
        col: colFromVisual(doc.text(target.line), target.v),
      }
      const placed = doc.insertColumn(at, rows)
      marks.B = placed.begin
      marks.K = placed.end
      this.cur = { ...placed.begin }
      return
    }

    const { begin, end } = block
    if (move && cmpPos(this.cur, begin) > 0 && cmpPos(this.cur, end) < 0) {
      return this.dialog.message("A block can't be moved inside itself.")
    }
    const text = doc.extract(begin, end)
    // A marker tracks the cursor through the delete
    marks._target = { ...this.cur }
    if (move) doc.deleteRange({ ...begin }, { ...end })
    const at = { ...marks._target }
    delete marks._target
    const after = doc.insertString(at, text)
    marks.B = at
    marks.K = after
    this.cur = { ...at }
  }

  async blockDelete() {
    const block = await this.needBlock()
    if (!block) return
    const doc = this.doc
    if (block.column) {
      this.unerase = ''
      doc.deleteColumn()
      this.cur = doc.clampPos({ line: block.top, col: this.cur.col })
    } else {
      // The cursor rides along as a temporary marker
      doc.marks._cur = { ...this.cur }
      this.unerase = doc.deleteRange({ ...block.begin }, { ...block.end })
      this.cur = { ...doc.marks._cur }
      delete doc.marks._cur
    }
    doc.marks.B = null
    doc.marks.K = null
  }

  async blockWrite() {
    const block = await this.needBlock()
    if (!block) return
    const spec = await askFile(this.fileCtx, 'Write the block to file?')
    if (!spec) return
    if (spec.drive === this.drive && spec.name === this.name) {
      return this.dialog.message(
        "That's the file you're editing - pick another name.",
      )
    }
    const { fs } = this.app
    if (await fs.exists(spec.drive, spec.name)) {
      const ok = await this.dialog.confirm(
        `${spec.drive}:${spec.name} exists. Overwrite?`,
      )
      if (!ok) return
    }
    const lines = block.column
      ? this.doc
          .extractColumn()
          .map((text) => ({ text: text.trimEnd(), hard: true }))
      : stringToLines(this.doc.extract(block.begin, block.end))
    await fs.write(spec.drive, spec.name, encodeDocument(lines, this.kind))
  }

  async readFile() {
    const spec = await askFile(
      this.fileCtx,
      'Read which file into the document?',
    )
    if (!spec) return
    const { fs } = this.app
    if (!(await fs.exists(spec.drive, spec.name))) {
      return this.dialog.message(`Can't find ${spec.drive}:${spec.name}.`)
    }
    const bytes = await fs.read(spec.drive, spec.name)
    const lines = decodeDocument(bytes)
    // Keep the file's final return so the text slots in as whole lines
    let last = bytes.length - 1
    while (last >= 0 && bytes[last] === 0x1a) last--
    const endsWithReturn = last >= 0 && (bytes[last] & 0x7f) === 0x0a
    if (lines.length > 1 && lines[lines.length - 1].text === '') lines.pop()
    const text = linesToString(lines) + (endsWithReturn ? '\n' : '')
    const at = { ...this.cur }
    const after = this.doc.insertString(at, text)
    // What came in is now the marked block
    this.columnMode = false
    this.blockHidden = false
    this.doc.marks.B = at
    this.doc.marks.K = after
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
        this.jump(() => this.toScreenEdge(-1))
        break
      case 'X':
        this.jump(() => this.toScreenEdge(1))
        break
      case 'R':
        this.jump(() => (this.cur = { line: 0, col: 0 }))
        break
      case 'C': {
        const last = doc.count - 1
        this.jump(() => (this.cur = { line: last, col: doc.text(last).length }))
        break
      }
      case 'Y':
        edit(doc.deleteToEnd(this.cur))
        break
      case 'BKSP':
      case 'H':
        edit(doc.deleteToStart(this.cur))
        break
      case 'F':
        this.run(() => this.find(false))
        break
      case 'A':
        this.run(() => this.find(true))
        break
      case 'P':
        if (this.prevPos) {
          const here = { ...this.cur }
          this.cur = { ...this.prevPos }
          this.prevPos = here
        }
        break
      case 'B':
      case 'K': {
        const m = doc.marks[k]
        if (m) this.jump(() => (this.cur = doc.clampPos(m)))
        else
          this.run(() => this.dialog.message(`No ^K${k} marker has been set.`))
        break
      }
      case '0':
      case '1':
      case '2':
      case '3':
      case '4':
      case '5':
      case '6':
      case '7':
      case '8':
      case '9': {
        const m = doc.marks[k]
        if (m) this.jump(() => (this.cur = doc.clampPos(m)))
        else
          this.run(() =>
            this.dialog.message(`Marker ${k} isn't set. Use ^K${k} to set it.`),
          )
        break
      }
      case 'L':
        this.run(() => this.spellCheck('rest'))
        break
      case 'N':
        this.run(() => this.spellCheck('word'))
        break
      case 'O':
        this.run(() => this.spellWord())
        break
      case 'I':
        this.run(() => this.goTo())
        break
    }
  }

  oPrefix(k) {
    switch (k) {
      case 'R':
        this.run(() => this.setRightMargin())
        break
      case 'C':
        if (this.doc.wrap) {
          this.doc.centreLine(this.cur.line)
          this.cur.col = this.doc.text(this.cur.line).length
        }
        break
      case 'T':
        this.showRuler = !this.showRuler
        break
      case 'W':
        this.doc.wrap = !this.doc.wrap
        break
      case 'L':
        this.run(() => this.setLeftMargin())
        break
      case 'P': {
        const pages = buildPages(this.doc.lines, { paged: this.paged })
        // Open at the page the cursor is on
        const want = this.layout.pageOf[this.cur.line]
        const preview = new Preview(this.app, {
          pages,
          drive: this.drive,
          name: this.name,
          back: this,
        })
        const i = pages.findIndex((p) => p.number === want)
        if (i > 0) preview.index = i
        this.app.setMode(preview)
        break
      }
      case 'X':
        this.doc.release = !this.doc.release
        break
      case 'G': {
        // Indent wrapped lines to the next tab stop, until Enter
        const doc = this.doc
        const base = doc.tempIndent ?? doc.marginsAt(this.cur.line).left
        const next = (Math.floor(base / TAB_WIDTH) + 1) * TAB_WIDTH
        if (next < doc.marginsAt(this.cur.line).right - 5) doc.tempIndent = next
        break
      }
      case 'J':
        this.doc.justify = !this.doc.justify
        break
      case 'S':
        this.run(() => this.setSpacing())
        break
      case 'D':
        this.showCodes = !this.showCodes
        setCodeWidth(this.showCodes ? 2 : 0)
        this.doc.touch()
        break
    }
  }

  pPrefix(k) {
    const code = PRINT_CODES[k]
    if (code) this.cur = this.doc.typeChar(this.cur, code, !this.insert)
  }

  jPrefix(k) {
    if (k === 'H') this.run(() => this.setHelpLevel())
    else if (EDITOR_HELP[k]) this.helpPage = EDITOR_HELP[k]
  }

  // Remember where we were before a long jump, for ^QP
  jump(fn) {
    const before = { ...this.cur }
    fn()
    if (before.line !== this.cur.line || before.col !== this.cur.col) {
      this.prevPos = before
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
    const n = this.textRows - 1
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
    if (row > this.top + this.textRows - 1) this.moveLines(-1)
  }

  toScreenEdge(dir) {
    let r = dir < 0 ? this.top : this.top + this.textRows - 1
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
    const rows = this.textRows
    if (row < this.top) this.top = row
    if (row > this.top + rows - 1) this.top = row - rows + 1

    const v = this.cursorVisual()
    while (v >= this.hs + TEXT_W) this.hs += HSCROLL_STEP
    while (v < this.hs) this.hs = Math.max(0, this.hs - HSCROLL_STEP)
  }

  // ---------- commands that ask questions ----------

  async run(fn) {
    this.busy = true
    try {
      await fn()
    } catch (err) {
      await this.dialog.message(`Disk error: ${err.message ?? err}`)
    } finally {
      this.busy = false
      this.highlight = null
      this.afterMove()
      this.app.redraw()
    }
  }

  async setHelpLevel() {
    const answer = await this.dialog.ask(
      `Help level is ${this.helpLevel}.  New level (0-3)?`,
      { hint: 'plain', max: 1 },
    )
    if (answer === null) return
    const n = Number(answer)
    if (!Number.isInteger(n) || n < 0 || n > 3) {
      return this.dialog.message('Help level must be 0, 1, 2 or 3.')
    }
    this.app.setHelpLevel(n)
  }

  async setRightMargin() {
    const v = visualCol(this.doc.text(this.cur.line), this.cur.col) + 1
    const answer = await this.dialog.ask(
      `Right margin is ${this.doc.right}.  New right margin (Enter = cursor column ${v})?`,
      { hint: 'plain', max: 3, allowEmpty: true },
    )
    if (answer === null) return
    const n = answer === '' ? v : Number(answer)
    if (!Number.isInteger(n) || n < 10 || n > 240) {
      return this.dialog.message('The right margin must be between 10 and 240.')
    }
    if (n <= this.doc.left + 6) {
      return this.dialog.message(
        'The right margin must be well right of the left margin.',
      )
    }
    this.doc.right = n
    this.doc.touch()
  }

  async setLeftMargin() {
    const v = visualCol(this.doc.text(this.cur.line), this.cur.col) + 1
    const answer = await this.dialog.ask(
      `Left margin is ${this.doc.left + 1}.  New left margin (Enter = cursor column ${v})?`,
      { hint: 'plain', max: 3, allowEmpty: true },
    )
    if (answer === null) return
    const n = answer === '' ? v : Number(answer)
    if (!Number.isInteger(n) || n < 1 || n > this.doc.right - 6) {
      return this.dialog.message(
        `The left margin must be between 1 and ${this.doc.right - 6}.`,
      )
    }
    this.doc.left = n - 1
    this.doc.touch()
  }

  async setSpacing() {
    const answer = await this.dialog.ask(
      `Line spacing is ${this.doc.spacing}.  New spacing (1-9)?`,
      { hint: 'plain', max: 1 },
    )
    if (answer === null) return
    const n = Number(answer)
    if (!Number.isInteger(n) || n < 1 || n > 9) {
      return this.dialog.message('Line spacing must be from 1 to 9.')
    }
    this.doc.spacing = n
    this.doc.touch()
  }

  async goTo() {
    const answer = await this.dialog.ask(
      this.paged
        ? 'Go to page number (or L and a line, e.g. L40)?'
        : 'Go to line number?',
      { hint: 'plain', max: 6 },
    )
    if (!answer) return
    let line
    const m = /^L?(\d+)$/.exec(answer)
    if (!m) return this.dialog.message('Please type a number.')
    const n = Number(m[1])
    if (!this.paged || answer.startsWith('L')) line = n - 1
    else {
      const idx = this.layout.pageOf.findIndex((p) => p >= n)
      line = idx < 0 ? this.doc.count - 1 : idx
    }
    line = Math.max(0, Math.min(this.doc.count - 1, line))
    this.jump(() => (this.cur = { line, col: 0 }))
  }

  // ---------- find & replace ----------

  async find(replace) {
    const findText = await this.dialog.ask('Find?', {
      upper: false,
      hint: 'find',
    })
    if (findText === null) return
    let replaceText = null
    if (replace) {
      replaceText = await this.dialog.ask('Replace with?', {
        upper: false,
        hint: 'find',
        allowEmpty: true,
      })
      if (replaceText === null) return
    }
    const options = await this.dialog.ask('Options?', {
      hint: 'options',
      allowEmpty: true,
      max: 10,
    })
    if (options === null) return
    this.lastFind = { findText, replaceText, opts: parseOptions(options) }
    await this.doFind(this.lastFind, true)
  }

  async doFind({ findText, replaceText, opts }, first) {
    const replacing = replaceText !== null
    let pos = { ...this.cur }
    if (first && opts.global) {
      const last = this.doc.count - 1
      pos = opts.back
        ? { line: last, col: this.doc.text(last).length }
        : { line: 0, col: 0 }
    }
    const start = { ...this.cur }

    if (!replacing) {
      let match = null
      for (let i = 0; i < Math.max(1, opts.count); i++) {
        const m = this.search(findText, pos, opts)
        if (!m) break
        match = m
        pos = opts.back
          ? { line: m.line, col: m.col }
          : { line: m.line, col: m.col + m.len }
      }
      if (!match) return this.dialog.message(`Can't find "${findText}".`)
      this.prevPos = start
      this.cur = opts.back
        ? { line: match.line, col: match.col }
        : { line: match.line, col: match.col + match.len }
      return
    }

    // Replace: with G every match, with a number that many, else just one
    const limit = opts.global ? Infinity : Math.max(1, opts.count)
    let found = 0
    let replaced = 0
    while (found < limit) {
      const m = this.search(findText, pos, opts)
      if (!m) break
      found++
      let doIt = true
      if (!opts.noAsk) {
        this.cur = { line: m.line, col: m.col + m.len }
        this.highlight = m
        this.afterMove()
        doIt = await this.dialog.confirm('Replace this one?')
        this.highlight = null
        if (doIt === null) break
      }
      if (doIt) {
        this.doc.replaceAt(m.line, m.col, m.len, replaceText)
        replaced++
        pos = opts.back
          ? { line: m.line, col: m.col }
          : { line: m.line, col: m.col + replaceText.length }
      } else {
        pos = opts.back
          ? { line: m.line, col: m.col }
          : { line: m.line, col: m.col + m.len }
      }
      this.cur = { ...pos }
    }

    if (found === 0) return this.dialog.message(`Can't find "${findText}".`)
    this.prevPos = start
    if (opts.global || opts.noAsk || limit > 1) {
      await this.dialog.message(`${replaced} replaced.`)
    }
  }

  // Finds the next match from pos. Matches stay within one line.
  search(text, pos, opts) {
    const doc = this.doc
    const norm = (s) => (opts.ignoreCase ? s.toLowerCase() : s)
    const needle = norm(text)
    const isWordChar = (c) => /[A-Za-z0-9']/.test(c ?? '')
    const ok = (hay, i) =>
      !opts.wholeWords ||
      (!isWordChar(hay[i - 1]) && !isWordChar(hay[i + needle.length]))

    if (!opts.back) {
      for (let line = pos.line; line < doc.count; line++) {
        const hay = norm(doc.text(line))
        let i = hay.indexOf(needle, line === pos.line ? pos.col : 0)
        while (i >= 0 && !ok(hay, i)) i = hay.indexOf(needle, i + 1)
        if (i >= 0) return { line, col: i, len: text.length }
      }
    } else {
      for (let line = pos.line; line >= 0; line--) {
        const hay = norm(doc.text(line))
        const limit = line === pos.line ? pos.col - 1 : hay.length
        if (limit < 0) continue
        let i = hay.lastIndexOf(needle, limit)
        while (i >= 0 && !ok(hay, i))
          i = i > 0 ? hay.lastIndexOf(needle, i - 1) : -1
        if (i >= 0) return { line, col: i, len: text.length }
      }
    }
    return null
  }

  // ---------- shorthand (Esc and a key) ----------

  shorthand(k) {
    if (k === '?') return this.run(() => this.editShorthand())
    const text = expandShorthand(k, loadShorthand())
    if (text === null) return
    for (const ch of text) {
      if (ch === '\n') this.cur = this.doc.splitLine(this.cur)
      else if (isStorable(ch) || ch < ' ') {
        this.cur = this.doc.typeChar(this.cur, ch, !this.insert)
      }
    }
  }

  shorthandMenu() {
    const defs = loadShorthand()
    const keys = Object.keys(defs).sort()
    const short = (t) =>
      (t.length > 13 ? t.slice(0, 12) + '…' : t).replace(/\n/g, '↵')
    const per = Math.ceil(Math.max(1, keys.length) / 2)
    const col = (list) => list.map((k) => [k, short(defs[k])])
    return {
      title: 'SHORTHAND',
      columns: [
        {
          head: 'Built in',
          items: [
            ['@', "today's date"],
            ['!', 'the time'],
            ['?', 'define / change'],
          ],
        },
        { head: 'Yours', items: col(keys.slice(0, Math.min(per, 5))) },
        { head: 'Yours', items: col(keys.slice(Math.min(per, 5), 10)) },
      ],
      footer: '~Esc~ cancels   ~?~ to define more',
    }
  }

  async editShorthand() {
    while (true) {
      const defs = loadShorthand()
      const keys = Object.keys(defs).sort()
      const listed = keys
        .slice(0, 12)
        .map((k) => `~${k}~ ${defs[k].replace(/\n/g, '↵').slice(0, 20)}`)
      const rows = []
      for (let i = 0; i < listed.length; i += 3)
        rows.push(listed.slice(i, i + 3).join('   '))
      const k = await this.dialog.choose(
        [
          'SHORTHAND - press a letter or digit to define it, Esc when done',
          ...(rows.length ? rows : ['(nothing defined yet)']),
        ],
        [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'],
      )
      if (k === null) return
      const text = await this.dialog.ask(
        `Esc ${k} types (^M for Enter, blank to remove)?`,
        {
          upper: false,
          hint: 'plain',
          max: 70,
          allowEmpty: true,
          initial: (defs[k] ?? '').replace(/\n/g, '^M'),
        },
      )
      if (text === null) continue
      if (text.trim()) defs[k] = text.replace(/\^M/g, '\n')
      else delete defs[k]
      saveShorthand(defs)
    }
  }

  // ---------- spelling ----------

  async withDictionary() {
    if (!this.dictReady) {
      this.notice = 'Loading the dictionary...'
      this.app.redraw()
      await loadSpeller(this.app.fs)
      this.notice = null
      this.dictReady = true
    }
  }

  // mode 'rest': from the cursor to the end.  mode 'word': the word here.
  async spellCheck(mode) {
    await this.withDictionary()
    const doc = this.doc
    let line = this.cur.line
    let col = this.cur.col
    if (mode === 'word') {
      const here = wordsIn(doc.text(line)).find(
        (w) => this.cur.col >= w.col && this.cur.col <= w.col + w.word.length,
      )
      if (!here) return this.dialog.message('The cursor needs to be on a word.')
      col = here.col
    }
    let checked = 0

    while (line < doc.count) {
      let rescan = false
      if (!doc.isDot(line)) {
        for (const w of wordsIn(doc.text(line))) {
          if (w.col < col) continue
          checked++
          if (isCorrect(w.word)) {
            if (mode === 'word')
              return this.dialog.message(`"${w.word}" is spelled correctly.`)
            continue
          }
          const result = await this.askAboutWord(line, w)
          if (result === null) return // stopped
          if (typeof result === 'number') {
            col = w.col + result
            rescan = true
            break
          }
          if (mode === 'word') return
        }
      }
      if (mode === 'word') return
      if (rescan) continue
      line++
      col = 0
    }
    await this.dialog.message(
      `Spelling check finished - ${checked} words looked at.`,
    )
  }

  // Shows one unknown word. Returns null to stop, a number (the length of
  // a replacement) if the word was changed, or true to carry on.
  async askAboutWord(line, w) {
    const doc = this.doc
    this.cur = { line, col: w.col }
    this.highlight = { line, col: w.col, len: w.word.length }
    this.afterMove()
    const options = suggest(w.word)
    const listed = options.map((o, i) => `~${i + 1}~ ${o}`).join('   ')
    const key = await this.dialog.choose(
      [
        `Not in the dictionary:  ${w.word}`,
        options.length ? `Did you mean   ${listed}` : 'No suggestions.',
        '~I~ ignore it   ~A~ add it to my words   ~E~ type the correction   ~Esc~ stop',
      ],
      ['I', 'A', 'E', ...options.map((_, i) => String(i + 1))],
    )
    this.highlight = null
    if (key === null) return null
    if (key === 'I') {
      ignore(w.word)
      return true
    }
    if (key === 'A') {
      await addWord(this.app.fs, w.word)
      return true
    }
    let fix = null
    if (key === 'E') {
      fix = await this.dialog.ask('Correct it to?', {
        upper: false,
        hint: 'plain',
        initial: w.word,
      })
      if (!fix || fix === w.word) return true
    } else {
      fix = options[Number(key) - 1]
    }
    doc.replaceAt(line, w.col, w.word.length, fix)
    this.cur = { line, col: w.col + fix.length }
    return fix.length
  }

  // ^QO: check a word that isn't in the document
  async spellWord() {
    const word = await this.dialog.ask('Check the spelling of?', {
      upper: false,
      hint: 'plain',
      max: 40,
    })
    if (!word) return
    await this.withDictionary()
    if (isCorrect(word.trim()))
      return this.dialog.message(`"${word.trim()}" is spelled correctly.`)
    const options = suggest(word.trim())
    return this.dialog.message(
      options.length
        ? `Not found. Try: ${options.join(', ')}`
        : `"${word.trim()}" isn't in the dictionary, and there are no suggestions.`,
    )
  }

  // ---------- files ----------

  async save(then) {
    if (this.isProtected) {
      return this.dialog.message(
        `${this.drive}:${this.name} is protected - save it under another name with ^KB ^KK ^KW, or unprotect it with C.`,
      )
    }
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
    this.afterMove()
    this.renderStatus(screen)

    if (this.dialog.open) {
      this.dialog.render(screen, STATUS_ROW)
    } else if (this.helpLevel === 3) {
      drawMenu(screen, STATUS_ROW + 1, MAIN_MENU)
    }
    if (this.menuArea > 0) screen.fill(0, this.rulerRow - 1, COLS, '─')

    if (this.showRuler) this.renderRuler(screen)
    this.renderText(screen)
    if (this.dialog.open) {
      // The dialog owns the cursor while it's open
      screen.clearLine(STATUS_ROW + 1)
      this.dialog.render(screen, STATUS_ROW)
    }

    if (this.prefix && this.prefixShown) this.renderPrefixMenu(screen)
    if (this.helpPage) this.renderHelpPage(screen)
  }

  renderPrefixMenu(screen) {
    const menu =
      this.prefix === 'ESC' ? this.shorthandMenu() : PREFIX_MENUS[this.prefix]
    const h = menuHeight(menu, this.prefix)
    // At help level 3 the prefix menu fills the main menu's space exactly
    const sepRow = Math.max(h + 1, this.menuArea > 0 ? this.rulerRow - 1 : 0)
    for (let y = 1; y < sepRow; y++) screen.clearLine(y)
    drawMenu(screen, 1, menu, { prefix: this.prefix })
    screen.fill(0, sepRow, COLS, '─')
    screen.hideCursor()
  }

  renderHelpPage(screen) {
    for (let y = 1; y < ROWS; y++) screen.clearLine(y)
    this.helpPage.forEach((line, i) => screen.putMarked(2, 2 + i, line))
    screen.put(
      2,
      ROWS - 1,
      'Press any key to go back to your document.',
      ATTR.DIM,
    )
    screen.hideCursor()
  }

  renderStatus(screen) {
    const { line } = this.cur
    const v = this.cursorVisual()
    const { pageOf, lineOnPage } = this.layout
    const page = pageOf[line] ?? 1
    const lineNo = this.paged ? (lineOnPage[line] ?? 1) : line + 1
    const doc = this.doc
    // Layout is a best guess at the 1987 status line
    const flags = [
      this.insert ? 'Insert' : '',
      this.paged && doc.justify ? 'Justify' : '',
      this.paged && doc.spacing > 1 ? `LS-${doc.spacing}` : '',
      doc.release ? 'Mar-Rel' : '',
      this.columnMode ? 'Column' : '',
      this.paged && !doc.wrap ? 'Wrap off' : '',
      this.isProtected ? 'Protected' : '',
      this.notice ?? '',
    ].filter(Boolean)
    const s =
      (this.prefix ?? '').padEnd(3) +
      `${this.drive}:${this.name}`.padEnd(16) +
      (this.paged ? `P${page}`.padEnd(6) : ''.padEnd(6)) +
      `L${lineNo}`.padEnd(7) +
      `C${v + 1}`.padEnd(7) +
      flags.join('  ')
    screen.put(0, STATUS_ROW, s.slice(0, COLS), ATTR.BRIGHT)
  }

  renderRuler(screen) {
    const { left, right } = this.doc.marginsAt(this.cur.line)
    const indent = this.doc.tempIndent
    let ruler = ''
    for (let x = 0; x < TEXT_W; x++) {
      const v = this.hs + x
      if (this.kind !== 'document') ruler += v % TAB_WIDTH === 0 ? '!' : '-'
      else if (v === left) ruler += 'L'
      else if (v === right - 1) ruler += 'R'
      else if (indent !== null && v === indent) ruler += 'V'
      else if (v < left || v >= right) ruler += ' '
      else ruler += v % TAB_WIDTH === 0 ? '!' : '-'
    }
    screen.put(0, this.rulerRow, ruler)
  }

  renderText(screen) {
    const top = this.textTop
    for (let r = 0; r < this.textRows; r++) {
      const y = top + r
      const info = this.rowInfo(this.top + r)

      if (info.pageBreak) {
        screen.fill(0, y, TEXT_W, '-', ATTR.DIM)
        screen.put(FLAG_COL, y, 'P', ATTR.DIM)
        continue
      }
      if (info.line >= this.doc.count) continue

      const line = this.doc.lines[info.line]
      for (const cell of this.lineCells(info.line).cells) {
        const x = cell.v - this.hs
        if (x >= 0 && x < TEXT_W) screen.put(x, y, cell.ch, cell.attr)
      }
      let flag = line.hard ? '<' : ' '
      const dot = this.paged ? dotCommand(line.text) : null
      if (dot) flag = KNOWN_DOTS.has(dot.name) ? ':' : '?'
      screen.put(FLAG_COL, y, flag, ATTR.DIM)
    }

    const v = this.cursorVisual()
    screen.setCursor(v - this.hs, top + this.rowOf(this.cur.line) - this.top)
  }

  // Screen column of the cursor, allowing for markers shown inline
  cursorVisual() {
    return this.lineCells(this.cur.line).colToVisual[this.cur.col] ?? 0
  }

  // Markers that appear inline on the screen, as <B>, <K> or <1>.
  // <B> and <K> show while the block is incomplete or hidden; once a
  // block is marked the text itself is highlighted instead.
  visibleMarks() {
    const out = []
    const { marks } = this.doc
    const showBK = !this.block || this.blockHidden
    for (const [name, m] of Object.entries(marks)) {
      if (!m || name.startsWith('_')) continue
      if ((name === 'B' || name === 'K') && !showBK) continue
      out.push({ name, ...m })
    }
    return out
  }

  // Builds the screen cells for one line: text, print codes, markers and
  // highlighting, plus a map from character index to screen column.
  lineCells(lineIndex) {
    const text = this.doc.text(lineIndex)
    const marks = this.visibleMarks()
      .filter((m) => m.line === lineIndex)
      .sort((a, b) => a.col - b.col || (a.name === 'B' ? -1 : 1))
    const hl = this.highlight?.line === lineIndex ? this.highlight : null
    const block = this.blockHidden ? null : this.block

    let inBlock = () => false
    if (block && !block.column) {
      inBlock = (i) =>
        cmpPos({ line: lineIndex, col: i }, block.begin) >= 0 &&
        cmpPos({ line: lineIndex, col: i }, block.end) < 0
    } else if (block && block.column) {
      inBlock = (i, tv) =>
        lineIndex >= block.top &&
        lineIndex <= block.bottom &&
        tv >= block.left &&
        tv < block.right
    }

    const cells = []
    const colToVisual = []
    let v = 0 // screen column
    let tv = 0 // text-only visual column (for column blocks)
    let mi = 0
    for (let i = 0; i <= text.length; i++) {
      while (mi < marks.length && marks[mi].col === i) {
        for (const ch of `<${marks[mi].name}>`) {
          cells.push({ ch, v: v++, attr: ATTR.BRIGHT | ATTR.REVERSE })
        }
        mi++
      }
      colToVisual[i] = v
      if (i === text.length) break
      const ch = text[i]
      const isCode = ch < ' '
      const inMatch = hl && i >= hl.col && i < hl.col + hl.len
      const selected = inBlock(i, tv)
      let attr = ATTR.NORMAL
      if (selected) attr = ATTR.REVERSE
      if (isCode || inMatch)
        attr = selected ? ATTR.NORMAL | ATTR.BRIGHT : ATTR.REVERSE
      const glyphs = isCode
        ? this.showCodes
          ? ['^', String.fromCharCode(ch.charCodeAt(0) + 64)]
          : []
        : [ch === SOFT_SPACE ? ' ' : ch]
      for (const g of glyphs) {
        cells.push({ ch: g, v: v++, attr })
        tv++
      }
    }
    return { cells, colToVisual }
  }
}

function parseOptions(s) {
  const up = s.toUpperCase()
  const digits = up.match(/\d+/)
  return {
    back: up.includes('B'),
    global: up.includes('G'),
    ignoreCase: up.includes('U'),
    wholeWords: up.includes('W'),
    noAsk: up.includes('N'),
    count: digits ? Number(digits[0]) : 1,
  }
}

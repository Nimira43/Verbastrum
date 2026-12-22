// The document model.
//
// A document is an array of lines, each ending in a soft or hard return,
// exactly as stored on disk. This keeps the classic editing feel:
//   - typing at the end of a line word-wraps onto a new soft line
//   - editing the middle of a paragraph does NOT reflow it - the line
//     just grows - until you press ^B to reform the paragraph
//   - a soft-wrapped line keeps its trailing space, as the old files did
//
// Positions are { line, col } where col is a character index into the text.
// Control characters (print codes like ^B) are stored as real characters and
// shown on screen as two columns, so "visual" columns can differ from col.
//
// Markers (<B>, <K> and 0-9) live in this.marks and are kept in step with
// every edit, because all changes go through five primitives:
//   _insert  _remove  _split  _join  _removeLine
//
// Text moving in and out (unerase, blocks, files) uses a flat string where
// '\n' is a hard return and '\r' a soft one.

export const TAB_WIDTH = 5

// Print codes show as two columns (^B), or none when hidden with ^OD
let codeWidth = 2
export function setCodeWidth(n) {
  codeWidth = n
}
export function charWidth(ch) {
  return ch < ' ' ? codeWidth : 1
}

// Soft spaces added by justification are stored as U+00A0 (0xA0 on disk)
export const SOFT_SPACE = '\u00a0'

export function visualWidth(text) {
  let w = 0
  for (const ch of text) w += charWidth(ch)
  return w
}

export function visualCol(text, col) {
  return visualWidth(text.slice(0, col))
}

// Nearest character index for a visual column (for up/down movement)
export function colFromVisual(text, target) {
  let w = 0
  for (let i = 0; i < text.length; i++) {
    const cw = charWidth(text[i])
    if (w + cw > target) return i
    w += cw
  }
  return text.length
}

export function cmpPos(a, b) {
  return a.line - b.line || a.col - b.col
}

export function linesToString(lines) {
  return lines
    .map(
      (l, i) => l.text + (i < lines.length - 1 ? (l.hard ? '\n' : '\r') : ''),
    )
    .join('')
}

export function stringToLines(s) {
  const lines = []
  let text = ''
  for (const ch of s) {
    if (ch === '\n' || ch === '\r') {
      lines.push({ text, hard: ch === '\n' })
      text = ''
    } else text += ch
  }
  lines.push({ text, hard: true })
  return lines
}

export class Document {
  constructor(lines, { wrap = true, right = 65, left = 0 } = {}) {
    this.lines = lines.length ? lines : [{ text: '', hard: true }]
    this.wrap = wrap
    this.right = right
    this.dirty = false
    this.marks = {} // B, K, 0-9 -> { line, col }
    this.left = left // left margin (0 = column 1)
    this.justify = false
    this.spacing = 1
    this.version = 0
    this.release = false // ^OX: margins released until the next Enter
    this.tempIndent = null // ^OG: wrap indent until the next Enter
  }

  touch() {
    this.dirty = true
    this.version++
  }

  // Margins in force at a line: the ruler's, unless a .lm or .rm dot
  // command above the line has changed them
  marginsAt(line) {
    let left = null
    let right = null
    for (let i = line - 1; i >= 0 && (left === null || right === null); i--) {
      const m = /^\.(lm|rm)\s*(\d+)/i.exec(this.text(i))
      if (!m) continue
      const n = Number(m[2])
      if (m[1].toLowerCase() === 'lm' && left === null)
        left = Math.max(0, n - 1)
      if (m[1].toLowerCase() === 'rm' && right === null) right = n
    }
    left = left ?? this.left
    right = right ?? this.right
    if (right <= left + 5) right = left + 6
    return { left, right }
  }

  isDot(line) {
    return this.text(line).startsWith('.')
  }

  get count() {
    return this.lines.length
  }

  text(i) {
    return this.lines[i]?.text ?? ''
  }

  clampPos(p) {
    const line = Math.max(0, Math.min(this.count - 1, p.line))
    return { line, col: Math.max(0, Math.min(this.text(line).length, p.col)) }
  }

  // ======================= primitives =======================

  eachMark(fn) {
    for (const [name, m] of Object.entries(this.marks)) if (m) fn(m, name)
  }

  _insert(line, col, s) {
    if (!s) return
    const L = this.lines[line]
    L.text = L.text.slice(0, col) + s + L.text.slice(col)
    this.eachMark((m, name) => {
      if (m.line !== line) return
      // Text typed exactly at <K> joins the block; at <B> it stays outside
      if (m.col > col || (m.col === col && name !== 'B')) m.col += s.length
    })
    this.touch()
  }

  _remove(line, col, n) {
    if (n <= 0) return ''
    const L = this.lines[line]
    const removed = L.text.slice(col, col + n)
    L.text = L.text.slice(0, col) + L.text.slice(col + n)
    this.eachMark((m) => {
      if (m.line === line && m.col > col) m.col = Math.max(col, m.col - n)
    })
    this.touch()
    return removed
  }

  // Break a line at col. The first part ends with `hard` (true = hard return);
  // the second part keeps the original line ending.
  _split(line, col, hard = true) {
    const L = this.lines[line]
    const after = { text: L.text.slice(col), hard: L.hard }
    L.text = L.text.slice(0, col)
    L.hard = hard
    this.lines.splice(line + 1, 0, after)
    this.eachMark((m) => {
      if (m.line > line) m.line++
      else if (m.line === line && m.col >= col) {
        m.line++
        m.col -= col
      }
    })
    this.touch()
  }

  // Join line with the next one; the result keeps the next line's ending
  _join(line) {
    if (line >= this.count - 1) return
    const L = this.lines[line]
    const next = this.lines[line + 1]
    const at = L.text.length
    L.text += next.text
    L.hard = next.hard
    this.lines.splice(line + 1, 1)
    this.eachMark((m) => {
      if (m.line === line + 1) {
        m.line = line
        m.col += at
      } else if (m.line > line + 1) m.line--
    })
    this.touch()
  }

  _removeLine(line) {
    if (this.count === 1) {
      this.lines[0].text = ''
      this.eachMark((m) => (m.col = 0))
      this.touch()
      return
    }
    const wasLast = line === this.count - 1
    const L = this.lines[line]
    this.lines.splice(line, 1)
    if (wasLast && L.hard) this.lines[line - 1].hard = true
    this.eachMark((m) => {
      if (m.line === line) {
        if (wasLast) {
          m.line = line - 1
          m.col = this.text(line - 1).length
        } else m.col = 0
      } else if (m.line > line) m.line--
    })
    this.touch()
  }

  // ======================= typing =======================

  typeChar(cur, ch, overtype) {
    const L = this.lines[cur.line]
    if (overtype && cur.col < L.text.length) {
      L.text = L.text.slice(0, cur.col) + ch + L.text.slice(cur.col + 1)
      this.touch()
    } else {
      this._insert(cur.line, cur.col, ch)
    }
    let c = { line: cur.line, col: cur.col + 1 }

    // Word wrap only when typing at the end of a line (best guess at the
    // original's behaviour - mid-line edits leave the line long until ^B).
    // Dot command lines never wrap, and ^OX lets one line run past.
    const { right } = this.marginsAt(c.line)
    const atEnd = c.col === L.text.length
    if (
      this.wrap &&
      !this.release &&
      !this.isDot(c.line) &&
      ch !== ' ' &&
      atEnd &&
      visualWidth(L.text) > right
    ) {
      c = this.wrapAtEnd(c)
    }
    return c
  }

  // Indent for wrapped lines: ^OG's temporary indent, else the left margin
  wrapIndent(line) {
    return this.tempIndent ?? this.marginsAt(line).left
  }

  wrapAtEnd(c) {
    const { right } = this.marginsAt(c.line)
    const t = this.lines[c.line].text
    const lead = t.length - t.trimStart().length
    let k = -1
    for (let p = t.length - 1; p > lead; p--) {
      if (t[p] === ' ' && visualWidth(t.slice(0, p)) <= right) {
        k = p
        break
      }
    }
    if (k < 0) return c // one enormous word - let it run long
    this._split(c.line, k + 1, false)
    if (this.justify) this.justifyLine(c.line, right)
    const indent = this.wrapIndent(c.line)
    this._insert(c.line + 1, 0, ' '.repeat(indent))
    return { line: c.line + 1, col: c.col - (k + 1) + indent }
  }

  // Pad a soft-ended line out to the right margin with soft spaces,
  // spread across the gaps between words (left-most gaps first)
  justifyLine(line, right) {
    const t = this.text(line)
    const body = t.trimEnd()
    const lead = body.length - body.trimStart().length
    let short = right - visualWidth(body)
    const gaps = []
    for (let i = lead + 1; i < body.length; i++) {
      if (body[i] === ' ' && body[i - 1] !== ' ') gaps.push(i)
    }
    if (short <= 0 || gaps.length === 0) return
    const each = Math.floor(short / gaps.length)
    let extra = short % gaps.length
    // Insert from the right so earlier positions stay valid
    for (let g = gaps.length - 1; g >= 0; g--) {
      const n = each + (g < extra ? 1 : 0)
      if (n > 0) this._insert(line, gaps[g], SOFT_SPACE.repeat(n))
    }
  }

  // Enter: split the line with a hard return
  splitLine(cur) {
    this._split(cur.line, cur.col, true)
    this.tempIndent = null
    this.release = false
    return { line: cur.line + 1, col: 0 }
  }

  // ======================= deleting =======================
  // Each returns { cur, removed } - removed feeds ^U unerase

  deleteChar(cur) {
    if (cur.col < this.text(cur.line).length) {
      return { cur, removed: this._remove(cur.line, cur.col, 1) }
    }
    return this.joinNext(cur)
  }

  joinNext(cur) {
    if (cur.line >= this.count - 1) return { cur, removed: '' }
    const removed = this.lines[cur.line].hard ? '\n' : ''
    this._join(cur.line)
    return { cur, removed }
  }

  deleteLeft(cur) {
    if (cur.col > 0) {
      const c = { line: cur.line, col: cur.col - 1 }
      return { cur: c, removed: this._remove(c.line, c.col, 1) }
    }
    if (cur.line === 0) return { cur, removed: '' }

    const prev = this.lines[cur.line - 1]
    const wasSoft = !prev.hard
    const join = { line: cur.line - 1, col: prev.text.length }
    this._join(join.line)
    // Backspacing over a soft return eats the soft space too
    if (wasSoft && join.col > 0 && prev.text[join.col - 1] === ' ') {
      const c = { line: join.line, col: join.col - 1 }
      this._remove(c.line, c.col, 1)
      return { cur: c, removed: '' }
    }
    return { cur: join, removed: '\n' }
  }

  // ^T - the word to the right and the spaces after it
  deleteWord(cur) {
    const t = this.text(cur.line)
    if (cur.col >= t.length) return this.joinNext(cur)
    let e = cur.col
    if (t[e] === ' ') {
      while (e < t.length && t[e] === ' ') e++
    } else {
      while (e < t.length && t[e] !== ' ') e++
      while (e < t.length && t[e] === ' ') e++
    }
    return { cur, removed: this._remove(cur.line, cur.col, e - cur.col) }
  }

  // ^Y - the whole line
  deleteLine(cur) {
    const L = this.lines[cur.line]
    const removed = L.text + '\n'
    this._removeLine(cur.line)
    return {
      cur: { line: Math.min(cur.line, this.count - 1), col: 0 },
      removed,
    }
  }

  // ^QY
  deleteToEnd(cur) {
    const n = this.text(cur.line).length - cur.col
    return { cur, removed: this._remove(cur.line, cur.col, n) }
  }

  // ^Q Backspace
  deleteToStart(cur) {
    const removed = this._remove(cur.line, 0, cur.col)
    return { cur: { line: cur.line, col: 0 }, removed }
  }

  // ======================= ranges =======================

  // Text between two positions as a flat string ('\n' hard, '\r' soft)
  extract(a, b) {
    if (a.line === b.line) return this.text(a.line).slice(a.col, b.col)
    let s = this.text(a.line).slice(a.col)
    for (let i = a.line; i < b.line; i++) {
      s += this.lines[i].hard ? '\n' : '\r'
      s +=
        i + 1 === b.line ? this.text(b.line).slice(0, b.col) : this.text(i + 1)
    }
    return s
  }

  deleteRange(a, b) {
    if (cmpPos(a, b) >= 0) return ''
    const removed = this.extract(a, b)
    if (a.line === b.line) {
      this._remove(a.line, a.col, b.col - a.col)
      return removed
    }
    this._remove(b.line, 0, b.col)
    for (let i = b.line - 1; i > a.line; i--) this._removeLine(i)
    this._remove(a.line, a.col, this.text(a.line).length - a.col)
    this._join(a.line)
    return removed
  }

  // Insert a flat string at cur. Returns the position just after it.
  insertString(cur, s) {
    let c = { ...cur }
    let part = ''
    const flush = () => {
      this._insert(c.line, c.col, part)
      c.col += part.length
      part = ''
    }
    for (const ch of s) {
      if (ch === '\n' || ch === '\r') {
        flush()
        this._split(c.line, c.col, ch === '\n')
        c = { line: c.line + 1, col: 0 }
      } else part += ch
    }
    flush()
    return c
  }

  // ======================= column blocks =======================
  // A column block is a rectangle of visual columns from <B> to <K>.

  columnBounds() {
    const { B, K } = this.marks
    const left = Math.min(
      visualCol(this.text(B.line), B.col),
      visualCol(this.text(K.line), K.col),
    )
    const right = Math.max(
      visualCol(this.text(B.line), B.col),
      visualCol(this.text(K.line), K.col),
    )
    return {
      top: Math.min(B.line, K.line),
      bottom: Math.max(B.line, K.line),
      left,
      right,
    }
  }

  extractColumn() {
    const { top, bottom, left, right } = this.columnBounds()
    const rows = []
    for (let i = top; i <= bottom; i++) {
      const t = this.text(i)
      const piece = t.slice(colFromVisual(t, left), colFromVisual(t, right))
      rows.push(
        piece + ' '.repeat(Math.max(0, right - left - visualWidth(piece))),
      )
    }
    return rows
  }

  deleteColumn() {
    const { top, bottom, left, right } = this.columnBounds()
    for (let i = top; i <= bottom; i++) {
      const t = this.text(i)
      const from = colFromVisual(t, left)
      this._remove(i, from, colFromVisual(t, right) - from)
    }
  }

  // Lay rows down as a rectangle with its top-left corner at cur
  insertColumn(cur, rows) {
    const v = visualCol(this.text(cur.line), cur.col)
    rows.forEach((row, r) => {
      const line = cur.line + r
      if (line >= this.count) {
        this.lines[this.count - 1].hard = true
        this.lines.push({ text: '', hard: true })
      }
      const t = this.text(line)
      const short = v - visualWidth(t)
      if (short > 0) this._insert(line, t.length, ' '.repeat(short))
      this._insert(line, colFromVisual(this.text(line), v), row)
    })
    const lastLine = cur.line + rows.length - 1
    const w = Math.max(0, ...rows.map(visualWidth))
    return {
      begin: { line: cur.line, col: colFromVisual(this.text(cur.line), v) },
      end: { line: lastLine, col: colFromVisual(this.text(lastLine), v + w) },
    }
  }

  // ======================= replace, centre, reform =======================

  replaceAt(line, col, len, text) {
    this._remove(line, col, len)
    this._insert(line, col, text)
  }

  // ^OC: centre the line between the margins
  centreLine(line) {
    const t = this.text(line)
    const lead = t.length - t.trimStart().length
    const body = t.trim()
    const { left, right } = this.marginsAt(line)
    const want = Math.max(
      left,
      left + Math.floor((right - left - visualWidth(body)) / 2),
    )
    if (want > lead) this._insert(line, 0, ' '.repeat(want - lead))
    else this._remove(line, 0, lead - want)
  }

  // ^B: reform the paragraph from the cursor line down
  reform(cur) {
    if (!this.wrap || this.isDot(cur.line)) {
      return { line: Math.min(cur.line + 1, this.count - 1), col: 0 }
    }
    const i = cur.line
    let j = i
    while (j < this.count - 1 && !this.lines[j].hard && !this.isDot(j + 1)) j++
    const { right } = this.marginsAt(i)
    const indent = this.wrapIndent(i)

    // Strip justification padding, so the paragraph can be laid out afresh
    for (let k = i; k <= j; k++) {
      let t = this.text(k)
      for (let p = t.length - 1; p >= 0; p--) {
        if (t[p] === SOFT_SPACE) this._remove(k, p, 1)
      }
      // Continuation lines lose their wrap indent; it's added back below
      if (k > i) {
        t = this.text(k)
        const lead = t.length - t.trimStart().length
        if (lead) this._remove(k, 0, lead)
      }
    }

    // Join the paragraph into one line through the primitives, so markers
    // follow along, adding a space where a soft break had none
    for (let k = i; k < j; k++) {
      const t = this.text(i)
      const next = this.text(i + 1)
      if (t && !t.endsWith(' ') && next && !next.startsWith(' ')) {
        this._insert(i, t.length, ' ')
      }
      this._join(i)
    }

    // Then wrap it again
    let line = i
    while (visualWidth(this.text(line)) > right) {
      const rest = this.text(line)
      const lead = rest.length - rest.trimStart().length
      let k = -1
      for (let p = rest.length - 1; p > lead; p--) {
        if (rest[p] === ' ' && visualWidth(rest.slice(0, p)) <= right) {
          k = p
          break
        }
      }
      if (k < 0) k = rest.indexOf(' ', lead + 1)
      if (k < 0) break
      let e = k
      while (rest[e + 1] === ' ') e++
      if (e + 1 >= rest.length) break
      this._split(line, e + 1, false)
      if (this.justify) this.justifyLine(line, right)
      line++
      if (indent) this._insert(line, 0, ' '.repeat(indent))
    }
    this.touch()

    // Cursor goes to the start of the next paragraph
    const next = line + 1
    if (next < this.count) return { line: next, col: 0 }
    return { line, col: this.text(line).length }
  }
}

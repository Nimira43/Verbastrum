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

export const TAB_WIDTH = 5

export function visualWidth(text) {
  let w = 0
  for (const ch of text) w += ch < ' ' ? 2 : 1
  return w
}

export function visualCol(text, col) {
  return visualWidth(text.slice(0, col))
}

// Nearest character index for a visual column (for up/down movement)
export function colFromVisual(text, target) {
  let w = 0
  for (let i = 0; i < text.length; i++) {
    const cw = text[i] < ' ' ? 2 : 1
    if (w + cw > target) return i
    w += cw
  }
  return text.length
}

export class Document {
  constructor(lines, { wrap = true, right = 65 } = {}) {
    this.lines = lines.length ? lines : [{ text: '', hard: true }]
    this.wrap = wrap
    this.right = right
    this.dirty = false
  }

  get count() {
    return this.lines.length
  }

  text(i) {
    return this.lines[i]?.text ?? ''
  }

  // ---------- typing ----------

  typeChar(cur, ch, overtype) {
    const L = this.lines[cur.line]
    const t = L.text
    if (overtype && cur.col < t.length) {
      L.text = t.slice(0, cur.col) + ch + t.slice(cur.col + 1)
    } else {
      L.text = t.slice(0, cur.col) + ch + t.slice(cur.col)
    }
    this.dirty = true
    let c = { line: cur.line, col: cur.col + 1 }

    // Word wrap only when typing at the end of a line (best guess at the
    // original's behaviour - mid-line edits leave the line long until ^B)
    const atEnd = c.col === L.text.length
    if (this.wrap && ch !== ' ' && atEnd && visualWidth(L.text) > this.right) {
      c = this.wrapAtEnd(c)
    }
    return c
  }

  wrapAtEnd(c) {
    const L = this.lines[c.line]
    const t = L.text
    const lead = t.length - t.trimStart().length
    let k = -1
    for (let p = t.length - 1; p > lead; p--) {
      if (t[p] === ' ' && visualWidth(t.slice(0, p)) <= this.right) {
        k = p
        break
      }
    }
    if (k < 0) return c // one enormous word - let it run long
    const head = t.slice(0, k + 1)
    const tail = t.slice(k + 1)
    L.text = head
    this.lines.splice(c.line + 1, 0, { text: tail, hard: L.hard })
    L.hard = false
    return { line: c.line + 1, col: c.col - head.length }
  }

  // Enter: split the line with a hard return
  splitLine(cur) {
    const L = this.lines[cur.line]
    const after = L.text.slice(cur.col)
    this.lines.splice(cur.line + 1, 0, { text: after, hard: L.hard })
    L.text = L.text.slice(0, cur.col)
    L.hard = true
    this.dirty = true
    return { line: cur.line + 1, col: 0 }
  }

  // ---------- deleting ----------
  // Each returns { cur, removed } - removed feeds ^U unerase

  deleteChar(cur) {
    const L = this.lines[cur.line]
    if (cur.col < L.text.length) {
      const removed = L.text[cur.col]
      L.text = L.text.slice(0, cur.col) + L.text.slice(cur.col + 1)
      this.dirty = true
      return { cur, removed }
    }
    return this.joinNext(cur)
  }

  joinNext(cur) {
    if (cur.line >= this.count - 1) return { cur, removed: '' }
    const L = this.lines[cur.line]
    const next = this.lines[cur.line + 1]
    const removed = L.hard ? '\n' : ''
    L.text += next.text
    L.hard = next.hard
    this.lines.splice(cur.line + 1, 1)
    this.dirty = true
    return {
      cur: { line: cur.line, col: Math.min(cur.col, L.text.length) },
      removed,
    }
  }

  deleteLeft(cur) {
    if (cur.col > 0) {
      const c = { line: cur.line, col: cur.col - 1 }
      return { cur: c, removed: this.deleteChar(c).removed }
    }
    if (cur.line === 0) return { cur, removed: '' }

    const prev = this.lines[cur.line - 1]
    const wasSoft = !prev.hard
    const join = { line: cur.line - 1, col: prev.text.length }
    this.joinNext(join)
    // Backspacing over a soft return eats the soft space too
    if (wasSoft && join.col > 0 && prev.text[join.col - 1] === ' ') {
      const c = { line: join.line, col: join.col - 1 }
      this.deleteChar(c)
      return { cur: c, removed: '' }
    }
    return { cur: join, removed: '\n' }
  }

  // ^T - the word to the right and the spaces after it
  deleteWord(cur) {
    const t = this.lines[cur.line].text
    if (cur.col >= t.length) return this.joinNext(cur)
    let e = cur.col
    if (t[e] === ' ') {
      while (e < t.length && t[e] === ' ') e++
    } else {
      while (e < t.length && t[e] !== ' ') e++
      while (e < t.length && t[e] === ' ') e++
    }
    return this.cut(cur.line, cur.col, e, cur)
  }

  // ^Y - the whole line
  deleteLine(cur) {
    const L = this.lines[cur.line]
    const removed = L.text + '\n'
    if (this.count > 1) {
      this.lines.splice(cur.line, 1)
      // Removing a hard-ended line after a soft one: keep paragraph ending
      if (L.hard && cur.line > 0 && cur.line === this.count) {
        this.lines[cur.line - 1].hard = true
      }
    } else {
      L.text = ''
    }
    this.dirty = true
    const line = Math.min(cur.line, this.count - 1)
    return { cur: { line, col: 0 }, removed }
  }

  // ^QY
  deleteToEnd(cur) {
    return this.cut(cur.line, cur.col, this.lines[cur.line].text.length, cur)
  }

  // ^Q Backspace
  deleteToStart(cur) {
    return this.cut(cur.line, 0, cur.col, { line: cur.line, col: 0 })
  }

  cut(line, from, to, after) {
    const L = this.lines[line]
    const removed = L.text.slice(from, to)
    if (removed) {
      L.text = L.text.slice(0, from) + L.text.slice(to)
      this.dirty = true
    }
    return { cur: after, removed }
  }

  // ^U - put text back at the cursor; the cursor stays where it was
  insertString(cur, s) {
    let c = { ...cur }
    const parts = s.split('\n')
    parts.forEach((part, i) => {
      const L = this.lines[c.line]
      L.text = L.text.slice(0, c.col) + part + L.text.slice(c.col)
      c.col += part.length
      if (i < parts.length - 1) c = this.splitLine(c)
    })
    this.dirty = true
    return { ...cur }
  }

  // Find & replace: swap len characters at line/col for text
  replaceAt(line, col, len, text) {
    const L = this.lines[line]
    L.text = L.text.slice(0, col) + text + L.text.slice(col + len)
    this.dirty = true
  }

  // ^OC: centre the line between the margins
  centreLine(line) {
    const L = this.lines[line]
    const body = L.text.trim()
    const room = this.right - visualWidth(body)
    L.text = ' '.repeat(Math.max(0, Math.floor(room / 2))) + body
    if (!L.hard) L.text += ' '
    this.dirty = true
  }

  // ---------- ^B: reform the paragraph from the cursor line down ----------

  reform(cur) {
    if (!this.wrap) return cur
    const i = cur.line
    let j = i
    while (j < this.count - 1 && !this.lines[j].hard) j++

    let text = ''
    for (let k = i; k <= j; k++) {
      const t = this.lines[k].text
      if (text && !text.endsWith(' ') && t && !t.startsWith(' ')) text += ' '
      text += t
    }

    const out = []
    let rest = text
    while (visualWidth(rest) > this.right) {
      const lead = rest.length - rest.trimStart().length
      let k = -1
      for (let p = rest.length - 1; p > lead; p--) {
        if (rest[p] === ' ' && visualWidth(rest.slice(0, p)) <= this.right) {
          k = p
          break
        }
      }
      if (k < 0) k = rest.indexOf(' ', lead + 1)
      if (k < 0) break
      let e = k
      while (rest[e + 1] === ' ') e++
      out.push(rest.slice(0, e + 1))
      rest = rest.slice(e + 1)
    }
    out.push(rest)

    const hard = this.lines[j].hard
    const fresh = out.map((t, n) => ({
      text: t,
      hard: n === out.length - 1 ? hard : false,
    }))
    this.lines.splice(i, j - i + 1, ...fresh)
    this.dirty = true

    // Cursor goes to the start of the next paragraph
    const next = i + fresh.length
    if (next < this.count) return { line: next, col: 0 }
    const last = this.count - 1
    return { line: last, col: this.lines[last].text.length }
  }
}

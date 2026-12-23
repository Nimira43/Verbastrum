// The print engine: turns a document's lines into finished pages.
//
// Each page is { number, rows } where rows has one entry per printed line
// (66 by default), and each row is an array of cells { ch, s }. `s` holds
// the print effects in force for that character:
//
//   BOLD 1   UNDER 2   ITALIC 4   DOUBLE 8   STRIKE 16   SUPER 32   SUB 64
//
// Dot commands are obeyed as they come, using the same paging rules as the
// on-screen page breaks (src/editor/layout.js), so the two always agree.
// In headers and footers a # becomes the page number.

import { dotCommand } from '../editor/layout.js'

export const FX = {
  BOLD: 1,
  UNDER: 2,
  ITALIC: 4,
  DOUBLE: 8,
  STRIKE: 16,
  SUPER: 32,
  SUB: 64,
}

const CODE_FX = {
  '\x02': FX.BOLD,
  '\x13': FX.UNDER,
  '\x19': FX.ITALIC,
  '\x04': FX.DOUBLE,
  '\x18': FX.STRIKE,
  '\x14': FX.SUPER,
  '\x16': FX.SUB,
}

// Text with print codes -> cells. Effects run until switched off again, and
// never spill past the end of a line.
export function toCells(text, offset = 0) {
  const cells = []
  for (let i = 0; i < offset; i++) cells.push({ ch: ' ', s: 0 })
  let s = 0
  for (const ch of text) {
    if (CODE_FX[ch] !== undefined) {
      s ^= CODE_FX[ch]
      continue
    }
    if (ch < ' ') continue // other control characters don't print
    cells.push({ ch: ch === '\u00a0' ? ' ' : ch, s })
  }
  return cells
}

export function buildPages(lines, { paged = true } = {}) {
  let pl = 66
  let mt = 3
  let mb = 8
  let ls = 1
  let po = 8 // page offset: columns of blank paper on the left
  let header = ''
  let footer = ''
  let omitNumbers = !paged
  let page = 1
  let nextPageNo = null

  const pages = []
  let current = null
  let used = 0
  let pending = false

  const start = () => {
    current = {
      number: page,
      pl,
      mt,
      mb,
      po,
      header,
      footer,
      omitNumbers,
      text: [],
    }
    used = 0
    pending = false
  }
  // Settings typed before the first line of a page still apply to that page
  const fresh = () => current && used === 0

  for (const line of lines) {
    const dot = paged ? dotCommand(line.text) : null
    if (dot) {
      const num = parseInt(dot.arg, 10)
      switch (dot.name) {
        case 'pl':
          if (num > 0) pl = num
          break
        case 'mt':
          if (num >= 0) mt = num
          break
        case 'mb':
          if (num >= 0) mb = num
          break
        case 'ls':
          if (num > 0) ls = num
          break
        case 'po':
          if (num >= 0) po = Math.min(num, 40)
          break
        case 'he':
          header = dot.arg
          break
        case 'fo':
          footer = dot.arg
          break
        case 'op':
          omitNumbers = true
          break
        case 'pg':
          omitNumbers = false
          break
        case 'pn':
          if (num > 0) {
            if (!current || fresh()) page = num
            else nextPageNo = num
          }
          break
        case 'pa':
          if (current && used > 0) pending = true
          break
        case 'cp':
          if (current && used > 0 && used + num * ls > pl - mt - mb)
            pending = true
          break
      }
      if (fresh()) {
        Object.assign(current, {
          number: page,
          pl,
          mt,
          mb,
          po,
          header,
          footer,
          omitNumbers,
        })
      }
      continue
    }

    const avail = Math.max(1, pl - mt - mb)
    if (!current) start()
    else if (pending || used + ls > avail) {
      pages.push(current)
      page = nextPageNo ?? page + 1
      nextPageNo = null
      start()
    }
    current.text.push({ text: line.text, row: used })
    used += ls
  }
  if (!current) start()
  pages.push(current)

  return pages.map(render)
}

function render(p) {
  const rows = Array.from({ length: p.pl }, () => [])
  const stamp = (s) => s.replace(/#/g, String(p.number))

  // Header two lines above the text, footer two lines below it (best guess)
  if (p.header) rows[Math.max(0, p.mt - 2)] = toCells(stamp(p.header), p.po)
  const footRow = Math.min(p.pl - 1, p.pl - p.mb + 1)
  if (p.footer) rows[footRow] = toCells(stamp(p.footer), p.po)
  else if (!p.omitNumbers) {
    // No footer: the page number goes in the middle of the footer line
    const n = String(p.number)
    rows[footRow] = toCells(
      n,
      p.po + Math.max(0, Math.floor((65 - n.length) / 2)),
    )
  }

  for (const { text, row } of p.text) {
    const r = p.mt + row
    if (r < p.pl) rows[r] = toCells(text, p.po)
  }
  return { number: p.number, rows }
}

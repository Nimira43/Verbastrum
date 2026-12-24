// Pagination: works out where pages break and what each line's page and
// line number are, honouring the dot commands that shape a page.
//
//   .pl n   page length in lines (default 66)
//   .mt n   top margin (default 3)      .mb n   bottom margin (default 8)
//   .ls n   line spacing from here on   .pa     start a new page
//   .cp n   new page unless n lines still fit
//   .pn n   number the next page n
//
// Dot command lines take no room on the printed page.
// The result is cached on the document's version number.

export const KNOWN_DOTS = new Set([
  'pa',
  'pl',
  'mt',
  'mb',
  'ls',
  'cp',
  'pn',
  'op',
  'pg',
  'he',
  'fo',
  'lm',
  'rm',
  'oj',
  'po',
  'ig',
  '..',
  'df',
  'rv',
  'av',
  'sv',
])

export function dotCommand(text) {
  if (!text.startsWith('.')) return null
  if (text.startsWith('..')) return { name: '..', arg: '' }
  const m = /^\.([a-zA-Z]{2})\s*(.*)$/.exec(text)
  if (!m) return { name: '?', arg: '' }
  return { name: m[1].toLowerCase(), arg: m[2].trim() }
}

export function paginate(doc, paged) {
  if (
    doc._layout &&
    doc._layout.version === doc.version &&
    doc._layout.paged === paged
  ) {
    return doc._layout
  }

  const n = doc.count
  const pageOf = new Array(n)
  const lineOnPage = new Array(n)
  const rowOfLine = new Array(n)
  const rows = [] // { line } or { pageBreak: nextPageNumber }

  let pl = 66
  let mt = 3
  let mb = 8
  let ls = Math.max(1, doc.spacing)
  let page = 1
  let nextPageNo = null
  let used = 0
  let pendingBreak = false

  const avail = () => Math.max(1, pl - mt - mb)

  for (let i = 0; i < n; i++) {
    const dot = paged ? dotCommand(doc.text(i)) : null

    if (dot) {
      const num = parseInt(dot.arg, 10)
      if (dot.name === 'pl' && num > 0) pl = num
      if (dot.name === 'mt' && num >= 0) mt = num
      if (dot.name === 'mb' && num >= 0) mb = num
      if (dot.name === 'ls' && num > 0) ls = num
      if (dot.name === 'pa' && used > 0) pendingBreak = true
      if (dot.name === 'cp' && num > 0 && used + num * ls > avail()) {
        if (used > 0) pendingBreak = true
      }
      if (dot.name === 'pn' && num > 0) {
        if (used === 0) page = num
        else nextPageNo = num
      }
      pageOf[i] = page
      lineOnPage[i] = used + 1
      rowOfLine[i] = rows.length
      rows.push({ line: i })
      continue
    }

    if (paged && (pendingBreak || used + ls > avail())) {
      page = nextPageNo ?? page + 1
      nextPageNo = null
      used = 0
      pendingBreak = false
      rows.push({ pageBreak: page })
    }
    pageOf[i] = page
    lineOnPage[i] = used + 1
    rowOfLine[i] = rows.length
    rows.push({ line: i })
    used += paged ? ls : 1
  }

  doc._layout = {
    version: doc.version,
    paged,
    rows,
    rowOfLine,
    pageOf,
    lineOnPage,
  }
  return doc._layout
}

// Pages -> a printable HTML document: A4 paper, a typewriter face at
// ten characters to the inch and six lines to the inch, like an old
// daisy-wheel or dot-matrix printer.

import { FX } from './pages.js'

const LINE = 1 / 6 // inches

function esc(ch) {
  if (ch === '&') return '&amp;'
  if (ch === '<') return '&lt;'
  if (ch === '>') return '&gt;'
  return ch
}

function styleFor(s) {
  const css = []
  if (s & (FX.BOLD | FX.DOUBLE)) css.push('font-weight:bold')
  if (s & FX.DOUBLE) css.push('text-shadow:0.25pt 0 0 #000')
  if (s & FX.ITALIC) css.push('font-style:italic')
  const deco = []
  if (s & FX.UNDER) deco.push('underline')
  if (s & FX.STRIKE) deco.push('line-through')
  if (deco.length) css.push(`text-decoration:${deco.join(' ')}`)
  if (s & FX.SUPER) css.push('vertical-align:0.35em;font-size:8pt')
  if (s & FX.SUB) css.push('vertical-align:-0.25em;font-size:8pt')
  return css.join(';')
}

function rowHtml(cells) {
  let out = ''
  let i = 0
  while (i < cells.length) {
    const s = cells[i].s
    let run = ''
    while (i < cells.length && cells[i].s === s) run += esc(cells[i++].ch)
    out += s ? `<span style="${styleFor(s)}">${run}</span>` : run
  }
  return out
}

export function pagesToHtml(pages, title = 'Verbastrum') {
  const body = pages
    .map(
      (p) =>
        `<div class="page">${p.rows
          .map((r) => `<div class="row">${rowHtml(r)}</div>`)
          .join('')}</div>`,
    )
    .join('\n')

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.page {
  width: 210mm; height: 297mm; box-sizing: border-box;
  padding-top: 0.3in; overflow: hidden;
  page-break-after: always; break-after: page;
}
.page:last-child { page-break-after: auto; break-after: auto; }
.row {
  height: ${LINE}in; line-height: ${LINE}in; white-space: pre;
  font-family: 'Courier New', Courier, monospace; font-size: 12pt; color: #111;
}
</style></head><body>
${body}
</body></html>`
}

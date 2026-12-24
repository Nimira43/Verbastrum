// The print questions and sending the job out.
// Used by P on the Opening Menu and ^KP in the editor.
//
// ctx: { app, dialog, back } - back is the mode to return to after a preview

import { buildPages } from '../print/pages.js'
import { pagesToHtml } from '../print/html.js'
import { printerRun } from './sound.js'
import { Preview } from './modes/Preview.js'

export async function printFlow(
  ctx,
  { lines, drive, name, paged = true, pages: prebuilt = null },
) {
  const { dialog, app } = ctx
  const all = prebuilt ?? buildPages(lines, { paged })

  const where = await dialog.ask(
    'Send it to:  P printer   D disk (PDF)   V view on screen  (Enter = P)?',
    { hint: 'plain', max: 1, allowEmpty: true },
  )
  if (where === null) return
  const dest = where || 'P'
  if (!['P', 'D', 'V'].includes(dest))
    return dialog.message('Please answer P, D or V.')

  if (dest === 'V') {
    app.setMode(
      new Preview(app, {
        pages: all,
        drive,
        name,
        back: ctx.back,
        lines,
        paged,
      }),
    )
    return
  }

  // Merged copies each number from 1, so a page range doesn't apply
  let first = 0
  let last = 0
  if (!prebuilt) {
    first = await askNumber(dialog, `First page (Enter = ${all[0].number})?`)
    if (first === null) return
    last = await askNumber(
      dialog,
      `Last page (Enter = ${all[all.length - 1].number})?`,
    )
    if (last === null) return
  }
  let copies = 1
  if (dest === 'P') {
    copies = await askNumber(dialog, 'Copies (Enter = 1)?')
    if (copies === null) return
    copies = copies || 1
  }

  const pages = all.filter(
    (p) => (!first || p.number >= first) && (!last || p.number <= last),
  )
  if (pages.length === 0) return dialog.message('No pages in that range.')

  await sendPages(ctx, pages, { dest, drive, name, copies })
}

// Enter on its own gives 0, meaning "the default"
async function askNumber(dialog, label) {
  const a = await dialog.ask(label, { hint: 'plain', max: 4, allowEmpty: true })
  if (a === null) return null
  if (a === '') return 0
  const n = Number(a)
  if (!Number.isInteger(n) || n < 1) {
    await dialog.message('Please type a whole number.')
    return null
  }
  return n
}

export async function sendPages(ctx, pages, { dest, drive, name, copies = 1 }) {
  const { dialog } = ctx
  const html = pagesToHtml(pages, `${drive}:${name}`)
  const host = window.verbastrum
  const count = `${pages.length} page${pages.length === 1 ? '' : 's'}`

  if (!host) {
    // Plain browser: the browser's own print dialog does both jobs
    printInBrowser(html)
    return dialog.message(`Sent ${count} to the browser's print dialog.`)
  }

  if (dest === 'D') {
    const base = name.split('.')[0]
    const result = await host.printToPdf(html, `${base}.PDF`)
    if (!result.ok) return dialog.message('Nothing saved.')
    await printerRun(Math.min(8, pages.length * 2))
    return dialog.message(`Saved ${count} to ${result.path}`)
  }

  const result = await host.printToPrinter(html, copies)
  if (!result.ok) {
    return dialog.message(
      result.reason === 'cancelled'
        ? 'Printing cancelled.'
        : `Printer trouble: ${result.reason}`,
    )
  }
  await printerRun(Math.min(10, pages.length * 3))
  return dialog.message(`${count} sent to the printer.`)
}

function printInBrowser(html) {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;left:-9999px'
  document.body.appendChild(frame)
  frame.contentDocument.open()
  frame.contentDocument.write(html)
  frame.contentDocument.close()
  setTimeout(() => {
    frame.contentWindow.focus()
    frame.contentWindow.print()
    setTimeout(() => frame.remove(), 1000)
  }, 200)
}

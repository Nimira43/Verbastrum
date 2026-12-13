// Small prompt engine used by the menus: ask for a line of text,
// a yes/no answer, or show a message and wait for Esc.
// Each returns a Promise, so menu commands read like a script:
//   const name = await this.dialog.ask('Document to open?')

import { ATTR } from '../screen/Screen.js'

export class Dialog {
  constructor(onChange) {
    this.active = null
    this.history = {}
    this.onChange = onChange
  }

  get open() {
    return this.active !== null
  }

  ask(label, { upper = true, max = 64, hint = 'file' } = {}) {
    return new Promise((resolve) => {
      this.active = { type: 'ask', label, value: '', upper, max, hint, resolve }
      this.onChange()
    })
  }

  confirm(label) {
    return new Promise((resolve) => {
      this.active = { type: 'confirm', label, resolve }
      this.onChange()
    })
  }

  message(text) {
    return new Promise((resolve) => {
      this.active = { type: 'message', text, resolve }
      this.onChange()
    })
  }

  close(result) {
    const a = this.active
    this.active = null
    a.resolve(result)
    this.onChange()
  }

  handleKey(key) {
    const a = this.active
    if (!a) return

    if (a.type === 'message') {
      if (key === 'ESC' || key === 'ENTER' || key === ' ') this.close()
      return
    }

    if (a.type === 'confirm') {
      if (key === 'y' || key === 'Y' || key === '^Y') this.close(true)
      else if (
        key === 'n' ||
        key === 'N' ||
        key === '^N' ||
        key === '^U' ||
        key === 'ESC'
      )
        this.close(false)
      return
    }

    // ask
    if (key === '^U' || key === 'ESC') return this.close(null)
    if (key === 'ENTER') {
      const v = a.value.trim()
      if (v) this.history[a.label] = v
      return this.close(v || null)
    }
    if (key === 'BKSP' || key === '^H' || key === 'LEFT' || key === '^S') {
      a.value = a.value.slice(0, -1)
      return
    }
    if (key === '^R') {
      a.value = this.history[a.label] ?? a.value
      return
    }
    if (key === '^Y') {
      a.value = ''
      return
    }
    if (key.length === 1 && a.value.length < a.max) {
      a.value += a.upper ? key.toUpperCase() : key
    }
  }

  // Draws into the menu area, rows top..top+7
  render(screen, top) {
    const a = this.active
    if (!a) return

    if (a.type === 'message') {
      screen.put(1, top + 1, a.text, ATTR.BRIGHT)
      screen.put(1, top + 3, 'Press Esc to continue.')
      screen.hideCursor()
      return
    }

    if (a.type === 'confirm') {
      screen.put(1, top + 1, a.label + ' (Y/N) ', ATTR.BRIGHT)
      screen.setCursor(1 + a.label.length + 7, top + 1)
      return
    }

    screen.put(1, top + 1, a.label + ' ', ATTR.BRIGHT)
    const x = 2 + a.label.length
    screen.put(x, top + 1, a.value)
    screen.setCursor(Math.min(79, x + a.value.length), top + 1)

    const help =
      a.hint === 'file'
        ? [
            '~Enter~ accept   ~^U~ cancel   ~Backspace~ erase   ~^Y~ clear line   ~^R~ recall last',
            'A drive letter may go first, as in ~B:REPORT.DOC~.  Names follow the',
            'DOS rule: up to 8 letters, then a dot and up to 3 more.',
          ]
        : ['~Enter~ accept   ~^U~ cancel   ~Backspace~ erase']
    help.forEach((line, i) =>
      screen.putMarked(1, top + 3 + i, line, ATTR.DIM, ATTR.NORMAL),
    )
  }
}

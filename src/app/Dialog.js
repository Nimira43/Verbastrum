// Small prompt engine used by the menus and the editor: ask for a line
// of text, a yes/no answer, or show a message and wait for Esc.
// Each returns a Promise, so commands read like a script:
//   const name = await this.dialog.ask('Document to open?')
//
// ask()     resolves to the text, '' (only with allowEmpty) or null if cancelled
// confirm() resolves to true (Y), false (N) or null (Esc / ^U)
// message() resolves when Esc, Enter or Space is pressed

import { ATTR } from '../screen/Screen.js'

const HINTS = {
  file: [
    '~Enter~ accept   ~^U~ cancel   ~Backspace~ erase   ~^Y~ clear line   ~^R~ recall last',
    'A drive letter may go first, as in ~B:REPORT.DOC~.  Names follow the',
    'DOS rule: up to 8 letters, then a dot and up to 3 more.',
  ],
  find: [
    '~Enter~ accept   ~^U~ cancel   ~Backspace~ erase   ~^Y~ clear line   ~^R~ recall last',
    'Type the text exactly as it appears in your document.',
  ],
  options: [
    '~B~ search backwards     ~G~ whole file      ~U~ ignore upper/lower case',
    '~W~ whole words only     ~N~ replace without asking',
    '~a number~ repeats that many times.  Mix them freely, e.g.  ~GUN~  or  ~3W~',
  ],
  plain: ['~Enter~ accept   ~^U~ cancel   ~Backspace~ erase'],
}

export class Dialog {
  constructor(onChange, getHelpLevel = () => 3) {
    this.active = null
    this.history = {}
    this.onChange = onChange
    this.getHelpLevel = getHelpLevel
  }

  get open() {
    return this.active !== null
  }

  // Screen rows the dialog needs below the status line, separator included
  rows() {
    const a = this.active
    if (!a) return 0
    if (a.type === 'ask' && this.getHelpLevel() > 0) return 7
    if (a.type === 'choose') return Math.max(4, a.lines.length + 2)
    return 4
  }

  ask(
    label,
    {
      upper = true,
      max = 64,
      hint = 'file',
      allowEmpty = false,
      initial = '',
    } = {},
  ) {
    return new Promise((resolve) => {
      this.active = {
        type: 'ask',
        label,
        value: initial,
        upper,
        max,
        hint,
        allowEmpty,
        resolve,
      }
      this.onChange()
    })
  }

  confirm(label) {
    return new Promise((resolve) => {
      this.active = { type: 'confirm', label, resolve }
      this.onChange()
    })
  }

  // A small menu: lines of text (~marked~ bits bright) and the keys that
  // answer it. Resolves to the key pressed (upper case), or null for Esc.
  choose(lines, keys) {
    return new Promise((resolve) => {
      this.active = {
        type: 'choose',
        lines,
        keys: keys.map((k) => k.toUpperCase()),
        resolve,
      }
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

    if (a.type === 'choose') {
      if (key === 'ESC' || key === '^U') return this.close(null)
      const k = key.length === 1 ? key.toUpperCase() : key
      if (a.keys.includes(k)) this.close(k)
      return
    }

    if (a.type === 'confirm') {
      if (key === 'y' || key === 'Y' || key === '^Y') this.close(true)
      else if (key === 'n' || key === 'N' || key === '^N') this.close(false)
      else if (key === '^U' || key === 'ESC') this.close(null)
      return
    }

    // ask
    if (key === '^U' || key === 'ESC') return this.close(null)
    if (key === 'ENTER') {
      const v = a.upper ? a.value.trim() : a.value
      if (v) this.history[a.label] = v
      if (!v) return this.close(a.allowEmpty ? '' : null)
      return this.close(v)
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

  // Draws below the status line, starting at row top+1
  render(screen, top) {
    const a = this.active
    if (!a) return

    if (a.type === 'message') {
      screen.put(1, top + 1, a.text, ATTR.BRIGHT)
      screen.put(1, top + 2, 'Press Esc to continue.')
      screen.hideCursor()
      return
    }

    if (a.type === 'choose') {
      a.lines.forEach((line, i) =>
        screen.putMarked(
          1,
          top + 1 + i,
          line,
          i === 0 ? ATTR.BRIGHT : ATTR.NORMAL,
          ATTR.BRIGHT,
        ),
      )
      screen.hideCursor()
      return
    }

    if (a.type === 'confirm') {
      const text = a.label + ' (Y/N) '
      screen.put(1, top + 1, text, ATTR.BRIGHT)
      screen.setCursor(1 + text.length, top + 1)
      return
    }

    screen.put(1, top + 1, a.label + ' ', ATTR.BRIGHT)
    const x = 2 + a.label.length
    screen.put(x, top + 1, a.value)
    screen.setCursor(Math.min(79, x + a.value.length), top + 1)

    if (this.getHelpLevel() === 0) return
    const help = HINTS[a.hint] ?? HINTS.plain
    help.forEach((line, i) =>
      screen.putMarked(1, top + 3 + i, line, ATTR.DIM, ATTR.NORMAL),
    )
  }
}

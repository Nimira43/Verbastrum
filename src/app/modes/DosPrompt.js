// X from the Opening Menu drops you to a pretend DOS prompt.
//   VS     start Verbastrum again
//   DIR    list the logged drive
//   A: B:  change drive
//   CLS    clear the screen
//   VER    version
//   INSTALL  run the installation again, for old times' sake
//   EXIT   close the Verbastrum window

import { ROWS, COLS } from '../../screen/Screen.js'
import { SignOn } from './SignOn.js'
import { Install } from './Install.js'

export class DosPrompt {
  // returnTo: a mode to go back to on EXIT (R from the Opening Menu)
  constructor(app, { returnTo = null } = {}) {
    this.app = app
    this.returnTo = returnTo
    this.out = returnTo
      ? [
          '',
          'Verbastrum is waiting in the background.',
          'Type EXIT to return to it.',
          '',
        ]
      : ['']
    this.input = ''
    this.busy = false
  }

  get prompt() {
    return `${this.app.state.drive}>`
  }

  print(line = '') {
    this.out.push(line)
    if (this.out.length > 200) this.out.splice(0, this.out.length - 200)
  }

  handleKey(key) {
    if (this.busy) return
    if (key === 'ENTER') return this.execute()
    if (key === 'BKSP' || key === '^H') {
      this.input = this.input.slice(0, -1)
      return
    }
    if (key === 'ESC') {
      this.input = ''
      return
    }
    if (key.length === 1 && this.input.length < 70) this.input += key
  }

  async execute() {
    const cmd = this.input.trim()
    this.print(this.prompt + this.input)
    this.input = ''
    const word = cmd.toUpperCase()

    if (word === '') return
    if (word === 'VS')
      return this.app.setMode(new SignOn(this.app, { skipPrompt: true }))
    if (word === 'INSTALL') return this.app.setMode(new Install(this.app))
    if (word === 'CLS') {
      this.out = []
      return
    }
    if (word === 'VER') {
      this.print('')
      this.print('Verbastrum DOS Version 3.30')
      this.print('')
      return
    }
    if (word === 'EXIT' && this.returnTo) return this.app.setMode(this.returnTo)
    if (word === 'EXIT') {
      if (window.verbastrum) return this.app.quitToHost()
      this.print('(EXIT closes the window when running under Electron)')
      return
    }
    if (/^[A-Z]:$/.test(word)) {
      if (['A', 'B'].includes(word[0])) this.app.state.drive = word[0]
      else this.print('Invalid drive specification')
      return
    }
    if (word === 'DIR') return this.dir()
    this.print('Bad command or file name')
    this.print('')
  }

  async dir() {
    this.busy = true
    const drive = this.app.state.drive
    try {
      const files = await this.app.fs.list(drive)
      this.print('')
      this.print(` Volume in drive ${drive} is VERBASTRUM`)
      this.print(` Directory of  ${drive}:\\`)
      this.print('')
      for (const f of files) {
        const [base, ext = ''] = f.name.split('.')
        this.print(
          `${base.padEnd(9)}${ext.padEnd(4)}${String(f.size).padStart(9)}`,
        )
      }
      this.print(`${String(files.length).padStart(9)} File(s)`)
      this.print('')
    } catch {
      this.print('Not ready reading drive ' + drive)
    } finally {
      this.busy = false
      this.app.redraw()
    }
  }

  render(screen) {
    const lines = [...this.out, this.prompt + this.input]
    const visible = lines.slice(-ROWS)
    visible.forEach((l, i) => screen.put(0, i, l.slice(0, COLS)))
    const last = visible.length - 1
    screen.setCursor(Math.min(COLS - 1, visible[last].length), last)
  }
}

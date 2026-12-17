// The Opening Menu - the "not editing" screen, with the directory below.
// Layout follows the 1987 original's structure; wording is Verbastrum's own.

import { ATTR, COLS } from '../../screen/Screen.js'
import { Dialog } from '../Dialog.js'
import { parseFileSpec } from '../../fs/index.js'
import { Editor } from './Editor.js'
import { HelpScreen } from './HelpScreen.js'
import { DosPrompt } from './DosPrompt.js'

const MENU_TOP = 1
const DIR_TOP = 11
const DIR_COLS = 5
const DIR_COL_W = 16

export class OpeningMenu {
  constructor(app) {
    this.app = app
    this.dialog = new Dialog(
      () => app.redraw(),
      () => app.state.helpLevel,
    )
    this.busy = false
  }

  enter() {
    this.app.refreshDirectory()
  }

  get state() {
    return this.app.state
  }

  handleKey(key) {
    if (this.dialog.open) return this.dialog.handleKey(key)
    if (this.busy) return

    // Commands work as plain letters or with Ctrl held
    const k = key.length === 1 ? key.toUpperCase() : key.replace(/^\^/, '')
    const commands = {
      D: () => this.openFile('document'),
      N: () => this.openFile('nondocument'),
      L: () => this.changeDrive(),
      F: () => this.toggleDirectory(),
      H: () => this.setHelpLevel(),
      E: () => this.renameFile(),
      O: () => this.copyFile(),
      Y: () => this.deleteFile(),
      J: () => this.app.setMode(new HelpScreen(this.app, 'opening')),
      X: () => this.app.setMode(new DosPrompt(this.app)),
      P: () => this.later('Printing'),
      M: () => this.later('Merge printing'),
      C: () => this.later('File protection'),
      R: () => this.later('Running a DOS command'),
      S: () => this.later('The spelling checker'),
    }
    const run = commands[k]
    if (run) this.run(run)
  }

  async run(fn) {
    this.busy = true
    try {
      await fn()
    } catch (err) {
      await this.dialog.message(`Disk error: ${err.message ?? err}`)
    } finally {
      this.busy = false
      this.app.redraw()
    }
  }

  later(what) {
    return this.dialog.message(`${what} arrives in a later release.`)
  }

  // ---------- commands ----------

  async askFile(label) {
    const answer = await this.dialog.ask(label)
    if (!answer) return null
    const spec = parseFileSpec(answer, this.state.drive)
    if (spec.error) {
      await this.dialog.message(spec.error)
      return null
    }
    return spec
  }

  async openFile(kind) {
    const label =
      kind === 'document' ? 'Document to open?' : 'Nondocument to open?'
    const spec = await this.askFile(label)
    if (!spec) return
    const { fs } = this.app
    let bytes = new Uint8Array()
    let isNew = false
    if (await fs.exists(spec.drive, spec.name)) {
      bytes = await fs.read(spec.drive, spec.name)
    } else {
      const create = await this.dialog.confirm(
        `Can't find ${spec.drive}:${spec.name}. Start a new file?`,
      )
      if (!create) return
      isNew = true
    }
    this.app.setMode(new Editor(this.app, { ...spec, kind, bytes, isNew }))
  }

  async changeDrive() {
    const answer = await this.dialog.ask(
      `Logged drive is ${this.state.drive}:  -  new drive?`,
      { hint: 'plain' },
    )
    if (!answer) return
    const d = answer.replace(':', '').trim()
    if (!['A', 'B'].includes(d))
      return this.dialog.message(`Drive ${d}: not ready`)
    this.state.drive = d
    await this.app.refreshDirectory()
  }

  toggleDirectory() {
    this.state.showDirectory = !this.state.showDirectory
  }

  async setHelpLevel() {
    const answer = await this.dialog.ask(
      `Help level is ${this.state.helpLevel}.  New level (0-3)?`,
      { hint: 'plain', max: 1 },
    )
    if (answer === null) return
    const n = Number(answer)
    if (!Number.isInteger(n) || n < 0 || n > 3) {
      return this.dialog.message('Help level must be 0, 1, 2 or 3.')
    }
    this.app.setHelpLevel(n)
  }

  async renameFile() {
    const from = await this.askFile('File to rename?')
    if (!from) return
    const { fs } = this.app
    if (!(await fs.exists(from.drive, from.name))) {
      return this.dialog.message(`Can't find ${from.drive}:${from.name}.`)
    }
    const to = await this.askFile(`Rename ${from.name} to?`)
    if (!to) return
    if (to.drive !== from.drive) {
      return this.dialog.message(
        'Rename stays on one drive. Use O to copy across.',
      )
    }
    if (await fs.exists(to.drive, to.name)) {
      return this.dialog.message(`${to.drive}:${to.name} already exists.`)
    }
    await fs.rename(from.drive, from.name, to.name)
    await this.app.refreshDirectory()
  }

  async copyFile() {
    const from = await this.askFile('File to copy from?')
    if (!from) return
    const { fs } = this.app
    if (!(await fs.exists(from.drive, from.name))) {
      return this.dialog.message(`Can't find ${from.drive}:${from.name}.`)
    }
    const to = await this.askFile(`Copy ${from.name} to?`)
    if (!to) return
    if (to.drive === from.drive && to.name === from.name) {
      return this.dialog.message("A file can't be copied onto itself.")
    }
    if (await fs.exists(to.drive, to.name)) {
      const ok = await this.dialog.confirm(
        `${to.drive}:${to.name} exists. Overwrite?`,
      )
      if (!ok) return
    }
    await fs.copy(from.drive, from.name, to.drive, to.name)
    await this.app.refreshDirectory()
  }

  async deleteFile() {
    const spec = await this.askFile('File to delete?')
    if (!spec) return
    const { fs } = this.app
    if (!(await fs.exists(spec.drive, spec.name))) {
      return this.dialog.message(`Can't find ${spec.drive}:${spec.name}.`)
    }
    const ok = await this.dialog.confirm(
      `Delete ${spec.drive}:${spec.name} for good?`,
    )
    if (!ok) return
    await fs.remove(spec.drive, spec.name)
    await this.app.refreshDirectory()
  }

  // ---------- drawing ----------

  render(screen) {
    screen.put(0, 0, ' not editing', ATTR.BRIGHT)

    if (this.dialog.open) this.dialog.render(screen, MENU_TOP)
    else this.renderMenu(screen)

    screen.fill(0, DIR_TOP - 1, COLS, '─')
    if (this.state.showDirectory) this.renderDirectory(screen)
  }

  renderMenu(screen) {
    const y = MENU_TOP
    screen.center(y, '═════   O P E N I N G   M E N U   ═════', ATTR.BRIGHT)

    const head = (x, w, title) => {
      const pad = w - title.length - 2
      const l = Math.floor(pad / 2)
      screen.put(
        x,
        y + 1,
        '─'.repeat(l) + ' ' + title + ' ' + '─'.repeat(pad - l),
      )
    }
    const item = (x, row, text) => screen.putMarked(x, y + row, text)

    // Column 1
    head(0, 26, 'Getting Ready')
    item(1, 2, '~L~  change logged drive')
    item(1, 3, `~F~  directory ${this.state.showDirectory ? 'off' : 'on'}`)
    item(1, 4, '~H~  set help level')
    screen.put(0, y + 5, '──── Opening a File ──────')
    item(1, 6, '~D~  open a document')
    item(1, 7, '~N~  open a nondocument')

    // Column 2
    head(27, 26, 'File Commands')
    item(28, 2, '~P~  print a file')
    item(28, 3, '~M~  merge print a file')
    item(28, 4, '~O~  copy a file')
    item(28, 5, '~E~  rename a file')
    item(28, 6, '~Y~  delete a file')
    item(28, 7, '~C~  protect a file')

    // Column 3
    head(54, 26, 'System')
    item(55, 2, '~R~  run a DOS command')
    item(55, 3, '~X~  exit to DOS')
    item(55, 4, '~J~  help')
    screen.put(54, y + 5, '──────── Extras ──────────')
    item(55, 6, '~S~  check spelling')

    for (let r = 2; r <= 7; r++) {
      screen.put(26, y + r, '│')
      screen.put(53, y + r, '│')
    }
    screen.put(26, y + 1, '┬')
    screen.put(53, y + 1, '┬')
    screen.put(26, y + 5, '┤')
    screen.put(53, y + 5, '├')
  }

  renderDirectory(screen) {
    const { drive, files } = this.state
    const where = window.verbastrum ? '' : '   (browser storage)'
    screen.put(1, DIR_TOP, `DIRECTORY of disk ${drive}:${where}`, ATTR.BRIGHT)
    const total = files.reduce((n, f) => n + f.size, 0)
    const summary = `${files.length} file${files.length === 1 ? '' : 's'}   ${Math.ceil(total / 1024)}k used`
    screen.put(COLS - summary.length - 1, DIR_TOP, summary, ATTR.DIM)

    if (files.length === 0) {
      screen.put(1, DIR_TOP + 2, '(no files)', ATTR.DIM)
      return
    }
    const rows = 24 - (DIR_TOP + 1)
    files.slice(0, rows * DIR_COLS).forEach((f, i) => {
      const col = Math.floor(i / rows)
      const row = i % rows
      screen.put(1 + col * DIR_COL_W, DIR_TOP + 1 + row, f.name)
    })
    if (files.length > rows * DIR_COLS) {
      screen.put(
        1,
        24,
        `...and ${files.length - rows * DIR_COLS} more`,
        ATTR.DIM,
      )
    }
  }
}

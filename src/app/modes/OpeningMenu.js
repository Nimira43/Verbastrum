// The Opening Menu - the "not editing" screen, with the directory below.
// Layout follows the 1987 original's structure; wording is Verbastrum's own.

import { ATTR, COLS } from '../../screen/Screen.js'
import { Dialog } from '../Dialog.js'
import {
  askFile,
  changeDrive,
  copyFile,
  deleteFile,
  protectFile,
  renameFile,
} from '../fileCommands.js'
import { readMaster, readRecords, mergePages } from '../../print/merge.js'
import { parseFileSpec } from '../../fs/index.js'
import { Editor } from './Editor.js'
import { printFlow } from '../printing.js'
import { decodeDocument } from '../wsformat.js'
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

  get ctx() {
    return { app: this.app, dialog: this.dialog }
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
      P: () => this.printFile(),
      M: () => this.mergePrint(),
      C: () => protectFile(this.ctx),
      R: () =>
        this.app.setMode(
          new DosPrompt(this.app, { returnTo: new OpeningMenu(this.app) }),
        ),
      S: () => this.openFile('document', { spell: true }),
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

  // ---------- commands ----------

  askFile(label) {
    return askFile(this.ctx, label)
  }

  async printFile() {
    const spec = await this.askFile('File to print?')
    if (!spec) return
    const { fs } = this.app
    if (!(await fs.exists(spec.drive, spec.name))) {
      return this.dialog.message(`Can't find ${spec.drive}:${spec.name}.`)
    }
    const lines = decodeDocument(await fs.read(spec.drive, spec.name))
    await printFlow(
      { app: this.app, dialog: this.dialog, back: this },
      { lines, ...spec },
    )
  }

  async mergePrint() {
    const spec = await this.askFile('Master document to merge print?')
    if (!spec) return
    const { fs } = this.app
    if (!(await fs.exists(spec.drive, spec.name))) {
      return this.dialog.message(`Can't find ${spec.drive}:${spec.name}.`)
    }
    const lines = decodeDocument(await fs.read(spec.drive, spec.name))
    const info = readMaster(lines)

    // Each record from the data file, or a single copy without one
    let records = [[]]
    if (info.dataFile) {
      const data = parseFileSpec(info.dataFile, spec.drive)
      if (data.error) {
        return this.dialog.message(`.df ${info.dataFile}: ${data.error}`)
      }
      if (!(await fs.exists(data.drive, data.name))) {
        return this.dialog.message(
          `Can't find the data file ${data.drive}:${data.name}.`,
        )
      }
      const text = new TextDecoder().decode(
        await fs.read(data.drive, data.name),
      )
      records = readRecords(text)
      if (records.length === 0) {
        return this.dialog.message('The data file is empty.')
      }
      if (info.fields.length === 0) {
        return this.dialog.message(
          'The master needs a .rv line naming the fields.',
        )
      }
    }

    const valueSets = []
    for (const [i, record] of records.entries()) {
      const values = { ...info.sets }
      info.fields.forEach((f, n) => (values[f] = record[n] ?? ''))
      for (const a of info.asks) {
        const label =
          records.length > 1 ? `Copy ${i + 1}: ${a.prompt}` : a.prompt
        const v = await this.dialog.ask(label, {
          upper: false,
          hint: 'plain',
          allowEmpty: true,
        })
        if (v === null) return
        values[a.name] = v
      }
      valueSets.push(values)
    }

    const pages = mergePages(lines, valueSets)
    await printFlow(
      { app: this.app, dialog: this.dialog, back: this },
      { lines, pages, ...spec },
    )
  }

  async openFile(kind, { spell = false } = {}) {
    const label = spell
      ? 'Document to check the spelling of?'
      : kind === 'document'
        ? 'Document to open?'
        : 'Nondocument to open?'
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
    const isProtected = !isNew && (await fs.isProtected(spec.drive, spec.name))
    this.app.setMode(
      new Editor(this.app, {
        ...spec,
        kind,
        bytes,
        isNew,
        isProtected,
        startSpell: spell,
      }),
    )
  }

  changeDrive() {
    return changeDrive(this.ctx)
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

  renameFile() {
    return renameFile(this.ctx)
  }

  copyFile() {
    return copyFile(this.ctx)
  }

  deleteFile() {
    return deleteFile(this.ctx)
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

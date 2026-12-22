// The first-run "installation", for nostalgia's sake: three program disks
// to feed in, files copying, and the drive clunking and whirring away.
// Runs once (or again from the DOS prompt with INSTALL). Esc skips it.

import { ATTR, COLS } from '../../screen/Screen.js'
import { SignOn } from './SignOn.js'
import { clunk, seek, motor } from '../sound.js'

// Verbastrum's own (imaginary) program files, disk by disk
const DISKS = [
  ['VERBAS.EXE', 'VBCORE.OVR', 'VBMENU.OVR', 'VBSCRN.OVR', 'VBKEYS.DAT'],
  ['VBBLOCK.OVR', 'VBFIND.OVR', 'VBFORMAT.OVR', 'VBHELP1.MSG', 'VBHELP2.MSG'],
  ['VBPRINT.OVR', 'VBMERGE.OVR', 'VBDICT.DCT', 'VBPRDRV.PDF', 'WELCOME.DOC'],
]

const STEP_MS = 520

export function needsInstall() {
  try {
    return !localStorage.getItem('verbastrum.installed')
  } catch {
    return false
  }
}

function markInstalled() {
  try {
    localStorage.setItem('verbastrum.installed', '1')
  } catch {
    // not fatal
  }
}

export class Install {
  constructor(app, { then = 'signon' } = {}) {
    this.app = app
    this.then = then
    this.stage = 'welcome' // welcome | insert | copying | done
    this.disk = 0
    this.file = 0
    this.copied = []
    this.lastStep = 0
    this.stopMotor = null
  }

  exit() {
    this.stopMotor?.()
  }

  finish() {
    markInstalled()
    this.app.setMode(
      new SignOn(this.app, { skipPrompt: this.then === 'signon' }),
    )
  }

  handleKey(key) {
    if (key === 'ESC') return this.finish()
    if (this.stage === 'welcome') {
      this.stage = 'insert'
    } else if (this.stage === 'insert') {
      clunk()
      this.stage = 'copying'
      this.file = 0
      this.lastStep = 0
      this.stopMotor = motor()
    } else if (this.stage === 'done') {
      this.finish()
    }
  }

  tick(time) {
    if (this.stage !== 'copying') return false
    if (!this.lastStep) this.lastStep = time
    if (time - this.lastStep < STEP_MS) return false
    this.lastStep = time

    const files = DISKS[this.disk]
    if (this.file < files.length) {
      seek(4 + Math.floor(Math.random() * 10))
      this.copied.push(files[this.file])
      this.file++
      return true
    }

    // Disk finished
    this.stopMotor?.()
    this.stopMotor = null
    this.disk++
    this.stage = this.disk < DISKS.length ? 'insert' : 'done'
    return true
  }

  render(screen) {
    const W = 64
    const x = (COLS - W) / 2
    screen.box(x, 1, W, 3, ATTR.BRIGHT)
    screen.center(2, 'VERBASTRUM  Release 4.0   -   Installation', ATTR.BRIGHT)

    const total = DISKS.flat().length
    const done = this.copied.length

    if (this.stage === 'welcome') {
      const lines = [
        'This program copies Verbastrum from its three program disks',
        'onto your computer. It takes a minute or two.',
        '',
        'You will be asked for each disk in turn. Keep them in order,',
        'and keep them safe - you will want them again one day.',
        '',
        'Press any key to begin, or Esc to skip installation.',
      ]
      lines.forEach((l, i) => screen.put(x + 2, 6 + i, l))
      screen.hideCursor()
      return
    }

    // Progress
    screen.put(
      x + 2,
      6,
      `Disk ${Math.min(this.disk + 1, DISKS.length)} of ${DISKS.length}`,
      ATTR.BRIGHT,
    )
    const barW = W - 4
    const filled = Math.round((done / total) * barW)
    screen.put(x + 2, 8, '█'.repeat(filled) + '░'.repeat(barW - filled))
    screen.put(
      x + 2,
      9,
      `${Math.round((done / total) * 100)}% complete`,
      ATTR.DIM,
    )

    // Recently copied files
    const recent = this.copied.slice(-8)
    recent.forEach((name, i) => {
      const last = i === recent.length - 1 && this.stage === 'copying'
      screen.put(
        x + 2,
        11 + i,
        `Copying  ${name}`,
        last ? ATTR.BRIGHT : ATTR.DIM,
      )
    })

    if (this.stage === 'insert') {
      screen.box(x + 6, 19, W - 12, 4, ATTR.BRIGHT)
      screen.center(
        20,
        `Insert Program Disk ${this.disk + 1} in drive A:`,
        ATTR.BRIGHT,
      )
      screen.center(21, 'then press any key when ready...')
    }
    if (this.stage === 'done') {
      screen.box(x + 6, 19, W - 12, 4, ATTR.BRIGHT)
      screen.center(20, 'Installation complete.', ATTR.BRIGHT)
      screen.center(21, 'Remove the last disk and press any key.')
    }
    screen.hideCursor()
  }
}

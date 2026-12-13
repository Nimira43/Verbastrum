// Start-up: a DOS prompt types the command, then the sign-on screen,
// then the Opening Menu. Any key skips ahead.

import { ATTR } from '../../screen/Screen.js'
import { OpeningMenu } from './OpeningMenu.js'

const COMMAND = 'vs'
const TYPE_START = 700
const TYPE_STEP = 170
const SIGNON_AT = TYPE_START + COMMAND.length * TYPE_STEP + 450
const MENU_AT = SIGNON_AT + 2800

export class SignOn {
  constructor(app, { skipPrompt = false } = {}) {
    this.app = app
    this.start = null
    this.skipPrompt = skipPrompt
    this.phase = ''
  }

  tick(time) {
    if (this.start === null)
      this.start = time - (this.skipPrompt ? SIGNON_AT : 0)
    const t = time - this.start
    let phase
    if (t >= MENU_AT) {
      this.app.setMode(new OpeningMenu(this.app))
      return false
    } else if (t >= SIGNON_AT) phase = 'signon'
    else {
      const typed = Math.max(
        0,
        Math.min(COMMAND.length, Math.floor((t - TYPE_START) / TYPE_STEP) + 1),
      )
      phase = `dos:${t < TYPE_START ? 0 : typed}`
    }
    if (phase !== this.phase) {
      this.phase = phase
      return true
    }
    return false
  }

  handleKey() {
    this.app.setMode(new OpeningMenu(this.app))
  }

  render(screen) {
    if (this.phase.startsWith('dos')) {
      const n = Number(this.phase.split(':')[1] ?? 0)
      const line = 'A>' + COMMAND.slice(0, n)
      screen.put(0, 0, line)
      screen.setCursor(line.length, 0)
      return
    }
    if (this.phase !== 'signon') return

    const W = 56
    const x = (80 - W) / 2
    const y = 5
    screen.box(x, y, W, 13, ATTR.BRIGHT)
    screen.center(y + 2, 'V  E  R  B  A  S  T  R  U  M', ATTR.BRIGHT)
    screen.center(y + 3, '─'.repeat(29), ATTR.NORMAL)
    screen.center(y + 4, 'Release 4.0', ATTR.BRIGHT)
    screen.center(y + 6, 'The word processor for people who type', ATTR.NORMAL)
    screen.center(y + 8, 'Copyright (c) 2026  Nick Rabone', ATTR.NORMAL)
    screen.center(
      y + 9,
      'An affectionate homage to the classics of 1987',
      ATTR.DIM,
    )
    screen.center(y + 10, 'Serial number  VB-0487-1987-0004', ATTR.DIM)

    screen.center(
      22,
      'Alt+P  phosphor colour     Alt+C  screen curve     F11  full screen',
      ATTR.DIM,
    )
    screen.hideCursor()
  }
}

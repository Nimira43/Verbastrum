// The application controller. Holds shared state and the current
// "mode" (a screen that draws itself and handles keys).

import { SignOn } from './modes/SignOn.js'
import { Install, needsInstall } from './modes/Install.js'

function loadHelpLevel() {
  try {
    const n = Number(localStorage.getItem('verbastrum.helpLevel') ?? 3)
    return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 3
  } catch {
    return 3
  }
}

export class App {
  constructor({ screen, fs, crt }) {
    this.screen = screen
    this.fs = fs
    this.crt = crt
    this.state = {
      drive: 'A',
      helpLevel: loadHelpLevel(),
      showDirectory: true,
      files: [],
    }
    this.mode = null
    this.setMode(needsInstall() ? new Install(this) : new SignOn(this))
  }

  setMode(mode) {
    this.mode?.exit?.()
    this.mode = mode
    this.mode.enter?.()
    this.redraw()
  }

  redraw() {
    this.screen.clear()
    this.screen.hideCursor()
    this.mode.render(this.screen)
    this.screen.dirty = true
  }

  handleKey(key) {
    // Monitor controls - outside the word processor itself
    if (key === 'ALT+P') return this.crt.cyclePhosphor()
    if (key === 'ALT+C') return this.crt.toggleCurvature()

    this.mode.handleKey(key)
    this.redraw()
  }

  tick(time) {
    if (this.mode.tick?.(time)) this.redraw()
  }

  async refreshDirectory() {
    try {
      this.state.files = await this.fs.list(this.state.drive)
    } catch {
      this.state.files = []
    }
    this.redraw()
  }

  setHelpLevel(n) {
    this.state.helpLevel = n
    try {
      localStorage.setItem('verbastrum.helpLevel', String(n))
    } catch {
      // not fatal
    }
  }

  quitToHost() {
    if (window.verbastrum) window.verbastrum.quit()
  }
}

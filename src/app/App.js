// The application controller. Holds shared state and the current
// "mode" (a screen that draws itself and handles keys).

import { SignOn } from './modes/SignOn.js'

export class App {
  constructor({ screen, fs, crt }) {
    this.screen = screen
    this.fs = fs
    this.crt = crt
    this.state = {
      drive: 'A',
      helpLevel: 3,
      showDirectory: true,
      files: [],
    }
    this.mode = null
    this.setMode(new SignOn(this))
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

  quitToHost() {
    if (window.verbastrum) window.verbastrum.quit()
  }
}

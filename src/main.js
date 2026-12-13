import '@fontsource/vt323'
import './style.css'
import { Screen } from './screen/Screen.js'
import { TextRenderer } from './screen/TextRenderer.js'
import { Crt } from './screen/Crt.js'
import { attachKeyboard } from './input/keyboard.js'
import { createFileSystem } from './fs/index.js'
import { App } from './app/App.js'

const PC_FONT = 'Px437 IBM VGA 8x16'
const FONT_STACK = `'${PC_FONT}', 'VT323', monospace`
const BLINK_MS = 270

// The genuine PC font is optional: drop the .woff into public/fonts
async function loadFonts() {
  try {
    const face = new FontFace(PC_FONT, 'url(./fonts/Px437_IBM_VGA_8x16.woff)')
    document.fonts.add(await face.load())
  } catch {
    // not present - VT323 it is
  }
  try {
    await document.fonts.load('32px "VT323"')
  } catch {
    // fall back to monospace
  }
}

async function boot() {
  await loadFonts()

  const screen = new Screen()
  const text = new TextRenderer(FONT_STACK)
  const crt = new Crt(document.getElementById('crt'), text.canvas)
  const fs = await createFileSystem()
  const app = new App({ screen, fs, crt })

  attachKeyboard(window, (key) => app.handleKey(key))

  let lastBlink = 0
  const frame = (time) => {
    if (time - lastBlink > BLINK_MS) {
      lastBlink = time
      screen.cursor.blinkOn = !screen.cursor.blinkOn
      if (screen.cursor.visible) screen.dirty = true
    }
    app.tick(time)
    if (screen.dirty) {
      text.draw(screen)
      crt.upload()
      screen.dirty = false
    }
    crt.render(time)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

boot()

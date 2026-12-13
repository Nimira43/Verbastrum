# VERBASTRUM Release 4.0

## by Nick Rabone

A faithful, keyboard-only homage to the great DOS word processors of 1987.
Electron + Vite + vanilla JS, drawn on an 80×25 text screen through a CRT shader.

## Running it

```bash
npm install
npm run dev          # Vite + Electron together, with hot reload
npm start            # build, then run Electron on the built files
npm run dev:browser  # plain browser only (Ctrl+W etc. will hit Chrome!)
```

Your drives are real folders:

```
Documents/Verbastrum/A
Documents/Verbastrum/B
```

**Monitor controls** (work everywhere): `Alt+P` phosphor colour (amber / green / white),
`Alt+C` flat or curved glass, `F11` full screen, `F12` dev tools (dev mode only).

### Optional: the genuine PC font

VT323 is bundled. For the true IBM VGA look, download the **Px437 IBM VGA 8x16** font
from the Ultimate Oldschool PC Font Pack (int10h.org, CC BY-SA 4.0) and save it as:

```
public/fonts/Px437_IBM_VGA_8x16.woff
```

It's picked up automatically when it's there.

## Architecture

```
electron/
  main.cjs        Window, no app menu (so every Ctrl key is ours), disk drives over IPC
  preload.cjs     window.verbastrum - the only bridge to the real file system
src/
  main.js         Boot: fonts → screen → CRT → file system → App, then the frame loop
  screen/
    Screen.js       80×25 chars + attributes (NORMAL, BRIGHT, REVERSE, UNDERLINE, DIM)
    TextRenderer.js Screen → offscreen canvas (1280×800), hand-drawn box/shade chars
    Crt.js          WebGL pass: curvature, scanlines, glow, vignette, phosphor tint
  input/
    keyboard.js     Browser events → tokens: '^K', 'a', 'ENTER', 'F1', 'ALT+P'...
  fs/
    index.js        Drive abstraction: Electron disk or browser localStorage
  app/
    App.js          Shared state + current mode; routes keys, redraws
    Dialog.js       Promise-based prompts: ask / confirm / message
    wsformat.js     Decoder for classic high-bit word processor files
    modes/          One class per screen: render(screen) + handleKey(key)
      SignOn.js, OpeningMenu.js, Viewer.js, HelpScreen.js, DosPrompt.js
```

### The three big ideas

**1. The screen is video memory.** Nothing draws directly. Every mode writes characters
and attributes into `Screen`, exactly like a DOS program poking `B800:0000`. The renderer
only repaints when `screen.dirty` is set, and the CRT shader runs every frame on top.

**2. Modes.** Each screen is a small class with `render(screen)` and `handleKey(key)`.
`App.setMode()` swaps them. The editor (Phase 2) will be one more mode, with its own
sub-state for prefix keys.

**3. Keys are tokens.** `^K` followed by `B` arrives as two tokens. The editor will run a
prefix state machine:

```
idle ──^K──► waiting for 2nd key ──(timeout ~1s at help 3+)──► show ^K menu
                     │                                            │
                     └────────────── 2nd key ◄────────────────────┘
                                       │
                                  run command → idle
```

### Phase 2 plan: the text buffer

- Document = array of **paragraphs** (text between hard returns).
- Line breaks inside a paragraph are _soft_ and recomputed by word wrap within the
  margins, so `^B` reflow and the soft/hard return distinction come for free.
- Cursor kept as `{ para, offset }`; screen position derived from the wrapped layout.
- Block markers `<B>` / `<K>` stored as positions; column blocks as rectangles.
- Saving writes the classic format: soft returns as `0x8D 0x0A`, hard as `0x0D 0x0A`,
  `^Z` at the end - so `wsformat.js` round-trips it.

## Roadmap

1. ✅ Electron shell, CRT screen, sign-on, Opening Menu, file commands, DOS prompt
2. Editor core: cursor diamond, insert/overtype, word wrap, `^B` reflow, status line
3. Prefix menus `^K ^Q ^O ^P` with delayed pop-ups and help levels 0-3
4. Blocks: mark, copy, move, delete, column blocks, read/write files, unerase
5. Formatting: margins, tabs, ruler, justification, spacing, page breaks, dot commands
6. Printing: print effects, headers/footers, page numbers, print preview and output
7. Extras: merge printing, spelling checker, shorthand macros

Anything marked `best guess` in the code is reconstructed from memory - adjust freely.

---

Verbastrum is an independent homage. It contains no code, text or artwork from the
original product. All names and trademarks belong to their owners.

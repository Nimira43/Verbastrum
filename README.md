# VERBASTRUM Release 4.0

A faithful, keyboard-only homage to the great DOS word processors of 1987.
Electron + Vite + vanilla JS, drawn on an 80×25 text screen through a CRT shader.

## Running it

```bash
npm install
npm run dev          # Vite + Electron together, with hot reload
npm start            # build, then run Electron on the built files
npm run dev:browser  # plain browser only (Ctrl+W etc. will hit Chrome!)
npm run dist         # build the Windows installer → release/Verbastrum-Setup-x.y.z.exe
```

### Installing on Windows

`npm run dist` produces `release/Verbastrum-Setup-1.0.0.exe`. Run it to install
Verbastrum with a desktop shortcut and a Start menu entry.

- **"Windows protected your PC"** - the app isn't code-signed. Click _More info_ →
  _Run anyway_. You'll only see this once.
- **Build fails with "Cannot create symbolic link"** - electron-builder unpacks a
  tool that contains symlinks. Turn on _Settings → System → For developers →
  Developer Mode_ (or run the terminal as Administrator) and run `npm run dist` again.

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
    fileCommands.js Copy / rename / delete / change drive - Opening Menu and ^K
    menus.js        Main menu + ^K ^Q ^O ^P ^J menus, print code table
    helpPages.js    ^J help pages
    wsformat.js     Decoder for classic high-bit word processor files
    modes/          One class per screen: render(screen) + handleKey(key)
      Install.js, SignOn.js, OpeningMenu.js, Editor.js, Preview.js, HelpScreen.js,
      DosPrompt.js
    sound.js        Floppy drive and dot-matrix printer sounds, synthesised in Web Audio
    spell.js        Spelling checker (nspell + bundled en_GB dictionary in dict/)
    shorthand.js    Esc shorthand: built-ins and your own phrases
    printing.js     The print questions and sending the job to the printer or PDF
  editor/
    Document.js     Lines with soft/hard returns, wrap, reform, justify, blocks, markers
    layout.js       Pagination and dot commands
  print/
    pages.js        Print engine: lines → pages of styled cells, headers, footers
    html.js         Pages → printable A4 HTML (Electron prints or saves it as PDF)
    merge.js        Merge printing: master + data file → filled-in copies
build/
  icon.ico, icon.png   App icon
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

### The text buffer

- A document is an array of **lines**, each ending in a soft or hard return,
  exactly as they're stored on disk.
- Typing at the end of a line word-wraps onto a new soft line. Editing the middle of
  a paragraph does **not** reflow it - the line grows until you press `^B`, which
  reforms from the cursor to the end of the paragraph. That's the classic feel.
- Soft-wrapped lines keep their trailing space, so files round-trip exactly.
- Cursor is `{ line, col }`; control characters display as two columns (`^B`).
- Markers (`<B>`, `<K>`, `0`-`9`) are kept in step with every edit: all changes go
  through five primitives (`_insert`, `_remove`, `_split`, `_join`, `_removeLine`)
  which adjust any marker they pass. Text moving in and out (unerase, blocks, files)
  is a flat string where `\n` is a hard return and `\r` a soft one.
- Saving writes soft returns as `0x8D 0x0A`, hard as `0x0D 0x0A`, then `^Z`.
  The previous version is kept as `NAME.BAK`. Nondocument files are plain DOS text.

## Editing keys

| Keys                          | Action                                                              |
| ----------------------------- | ------------------------------------------------------------------- |
| `^E ^X ^S ^D` / arrows        | Up, down, left, right                                               |
| `^A ^F`                       | Word left / right                                                   |
| `^R ^C` / PgUp PgDn           | Up / down a screen                                                  |
| `^W ^Z`                       | Scroll up / down a line                                             |
| `^QS ^QD` / Home End          | Start / end of line                                                 |
| `^QE ^QX`                     | Top / bottom of screen                                              |
| `^QR ^QC`                     | Start / end of document                                             |
| `^QP`                         | Back to the previous spot                                           |
| `^QI`                         | Go to a page (or `L40` for line 40)                                 |
| `^V` / Ins                    | Insert on/off                                                       |
| Enter, `^N`                   | Hard return (`^N` leaves the cursor where it is)                    |
| Backspace, `^G` / Del         | Delete left / delete at cursor                                      |
| `^T ^Y`                       | Delete word right / delete line                                     |
| `^QY`, `^Q Backspace`         | Delete to end / start of line                                       |
| `^U`                          | Unerase the last deleted word, line or part-line                    |
| `^B`                          | Reform paragraph                                                    |
| Tab                           | Next tab stop                                                       |
| `^QF`                         | Find                                                                |
| `^QA`                         | Find and replace                                                    |
| `^L`                          | Find or replace again                                               |
| `^OR`                         | Right margin                                                        |
| `^OC`                         | Centre the line                                                     |
| `^OT ^OW`                     | Ruler on/off, word wrap on/off                                      |
| `^PB ^PS ^PY ^PD ^PX ^PT ^PV` | Print codes: bold, underline, italic, double, strike, super, sub    |
| `^JH`                         | Help level 0-3                                                      |
| `^JM ^JS ^JR ^JF ^JP`         | Help pages                                                          |
| `^KS ^KD ^KX ^KQ`             | Save and carry on / save and close / save and exit to DOS / abandon |

### Find options

Typed at the `Options?` prompt, in any combination:
`B` backwards, `G` whole file, `U` ignore case, `W` whole words, `N` replace without
asking, and a number to repeat that many times - e.g. `GUN` replaces everywhere
without asking, ignoring case.

### Help levels

`3` main menu and prefix menus - `2` prefix menus only - `1` no menus - `0` no menus
and no hints. Prefix menus pop up after a short pause, so fast typists never see them.

## Roadmap

1. ✅ Electron shell, CRT screen, sign-on, Opening Menu, file commands, DOS prompt
2. ✅ Editor core: cursor diamond, insert/overtype, word wrap, `^B` reform, saving, Windows installer
3. ✅ Main menu, prefix menus with delayed pop-ups, help levels 0-3, find & replace, print codes
4. ✅ Blocks: mark, copy, move, delete, column blocks, read/write files, place markers, file commands
5. ✅ Formatting: margins, indent, justification, spacing, page breaks, dot commands, installer, reference card
6. ✅ Printing: print effects, headers/footers, page numbers, preview, printer and PDF
7. ✅ Extras: merge printing, spelling checker, shorthand, file protection, run DOS

**Verbastrum 1.0 - complete.** The only thing left out is hyphen help (`^OH`).

Anything marked `best guess` in the code is reconstructed from memory - adjust freely.

---

Verbastrum is an independent homage. It contains no code, text or artwork from the
original product. All names and trademarks belong to their owners.

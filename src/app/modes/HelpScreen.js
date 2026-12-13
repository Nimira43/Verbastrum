// Help pages, written in Verbastrum's own words.

import { ATTR } from '../../screen/Screen.js'
import { OpeningMenu } from './OpeningMenu.js'

const PAGES = {
  opening: [
    '~HELP - THE OPENING MENU~',
    '',
    'This is where every session begins. Nothing is being edited yet, so the',
    'menu offers ways to open, copy, rename and delete files. Press a command',
    'letter on its own - holding Ctrl as well works just the same.',
    '',
    '~Drives~   Your files sit on drive A: or drive B:. In Verbastrum these are',
    '         real folders inside Documents/Verbastrum on your computer. Use',
    '         ~L~ to change the logged drive, or put the drive first, B:NAME.DOC.',
    '',
    '~Names~    DOS rules apply: up to eight characters, a dot, then up to three',
    '         more. LETTER.DOC, CHAPTER1.TXT and NOTES are all fine.',
    '',
    '~Help levels~  ~3~ shows every menu.  ~2~ hides the main editing menu.',
    '         ~1~ hides the prefix menus as well.  ~0~ hides the hints too, for',
    '         when your fingers know it all. Change it with ~H~.',
    '',
    '~Monitor~  Alt+P changes phosphor colour, Alt+C flattens the screen curve,',
    '         and F11 goes full screen. These belong to the "monitor", not to',
    '         the word processor, so they work everywhere.',
  ],
}

export class HelpScreen {
  constructor(app, topic) {
    this.app = app
    this.lines = PAGES[topic] ?? PAGES.opening
  }

  handleKey() {
    this.app.setMode(new OpeningMenu(this.app))
  }

  render(screen) {
    screen.put(0, 0, ' not editing', ATTR.BRIGHT)
    this.lines.forEach((line, i) => screen.putMarked(2, 2 + i, line))
    screen.put(2, 24, 'Press any key to return.', ATTR.DIM)
  }
}

// Editing menus. Layout echoes the classic structure (a main menu at help
// level 3, and a menu for each prefix key); all wording is Verbastrum's own.
//
// Each item is [key, label]. (An item marked 'later' would be drawn dim.)

import { ATTR, COLS } from '../screen/Screen.js'

export const MAIN_MENU = {
  title: 'M A I N   M E N U',
  columns: [
    {
      head: 'Cursor',
      items: [
        ['^E', 'up'],
        ['^X', 'down'],
        ['^S', 'left'],
        ['^D', 'right'],
        ['^A', 'word left'],
        ['^F', 'word right'],
      ],
    },
    {
      head: 'Scroll',
      items: [
        ['^W', 'line up'],
        ['^Z', 'line down'],
        ['^R', 'screen up'],
        ['^C', 'screen down'],
      ],
    },
    {
      head: 'Delete',
      items: [
        ['^G', 'character'],
        ['Del', 'left char'],
        ['^T', 'word'],
        ['^Y', 'line'],
        ['^U', 'unerase'],
      ],
    },
    {
      head: 'Other',
      items: [
        ['^V', 'insert on/off'],
        ['^B', 'reform para'],
        ['^N', 'split the line'],
        ['^I', 'tab'],
        ['^L', 'find again'],
        ['^J', 'help'],
      ],
    },
  ],
  footer:
    'Menus:  ~^K~ blocks & saving  ~^Q~ quick & find  ~^O~ format  ~^P~ print  ~Esc~ shorthand',
}

export const PREFIX_MENUS = {
  '^K': {
    title: 'BLOCKS & SAVING',
    columns: [
      {
        head: 'Saving',
        items: [
          ['S', 'save, carry on'],
          ['D', 'save, close'],
          ['X', 'save, exit'],
          ['Q', 'abandon'],
        ],
      },
      {
        head: 'Blocks',
        items: [
          ['B', 'mark start'],
          ['K', 'mark end'],
          ['H', 'hide/show'],
          ['C', 'copy'],
          ['V', 'move'],
          ['Y', 'delete'],
        ],
      },
      {
        head: 'Block files',
        items: [
          ['W', 'write to file'],
          ['R', 'read a file'],
          ['N', 'column on/off'],
          ['0-9', 'set marker'],
        ],
      },
      {
        head: 'Files',
        items: [
          ['O', 'copy a file'],
          ['E', 'rename a file'],
          ['J', 'delete a file'],
          ['L', 'change drive'],
          ['P', 'print'],
        ],
      },
    ],
  },

  '^Q': {
    title: 'QUICK MOVES & FIND',
    columns: [
      {
        head: 'Cursor',
        items: [
          ['S', 'line start'],
          ['D', 'line end'],
          ['E', 'top of screen'],
          ['X', 'foot of screen'],
          ['R', 'start of file'],
          ['C', 'end of file'],
        ],
      },
      {
        head: 'Find & spell',
        items: [
          ['F', 'find text'],
          ['A', 'find & replace'],
          ['L', 'spell check'],
          ['N', 'spell this word'],
          ['O', 'spell a word'],
        ],
      },
      {
        head: 'Delete',
        items: [
          ['Y', 'to end of line'],
          ['Del', 'to line start'],
        ],
      },
      {
        head: 'Go to',
        items: [
          ['P', 'previous spot'],
          ['I', 'page or line'],
          ['B', 'block start'],
          ['K', 'block end'],
          ['0-9', 'marker'],
        ],
      },
    ],
  },

  '^O': {
    title: 'ON-SCREEN FORMAT',
    columns: [
      {
        head: 'Margins',
        items: [
          ['R', 'right margin'],
          ['C', 'centre the line'],
          ['L', 'left margin'],
          ['X', 'margin release'],
          ['G', 'indent to tab'],
        ],
      },
      {
        head: 'Display',
        items: [
          ['T', 'ruler on/off'],
          ['W', 'word wrap on/off'],
          ['D', 'codes show/hide'],
          ['P', 'page preview'],
        ],
      },
      {
        head: 'Layout',
        items: [
          ['J', 'justify on/off'],
          ['S', 'line spacing'],
        ],
      },
    ],
  },

  '^P': {
    title: 'PRINT CODES',
    columns: [
      {
        head: 'Emphasis',
        items: [
          ['B', 'bold'],
          ['S', 'underline'],
          ['Y', 'italic'],
          ['D', 'double strike'],
          ['X', 'strike out'],
        ],
      },
      {
        head: 'Position',
        items: [
          ['T', 'superscript'],
          ['V', 'subscript'],
        ],
      },
    ],
    footer: 'Use codes in pairs, on and off.  ^OP shows them in place.',
  },

  '^J': {
    title: 'HELP',
    columns: [
      {
        head: 'Settings',
        items: [['H', 'help level']],
      },
      {
        head: 'Explain',
        items: [
          ['M', 'the menus'],
          ['S', 'the status line'],
          ['R', 'the ruler'],
          ['F', 'the flag column'],
          ['P', 'print codes'],
          ['B', 'blocks'],
          ['D', 'dot commands'],
          ['W', 'spelling'],
          ['G', 'merge printing'],
          ['E', 'shorthand (Esc)'],
        ],
      },
    ],
  },
}

// Print code characters, as stored in the file
export const PRINT_CODES = {
  B: '\x02', // bold
  D: '\x04', // double strike
  S: '\x13', // underline
  T: '\x14', // superscript
  V: '\x16', // subscript
  X: '\x18', // strike out
  Y: '\x19', // italic
}

// Draws a menu starting at row y. Returns rows used (not counting separator).
export function drawMenu(screen, y, menu, { prefix = null } = {}) {
  const cols = menu.columns.length
  const w = Math.floor(COLS / cols)
  const rows = Math.max(...menu.columns.map((c) => c.items.length))

  menu.columns.forEach((col, i) => {
    const x = i * w
    const head = ` ${col.head} `
    const pad = w - head.length
    const l = Math.floor(pad / 2)
    const line = '─'.repeat(l) + head + '─'.repeat(pad - l)
    screen.put(x, y, line, ATTR.NORMAL)

    col.items.forEach(([key, label, later], r) => {
      const keyText = key.padEnd(4)
      if (later) {
        screen.put(x + 1, y + 1 + r, keyText + label, ATTR.DIM)
      } else {
        screen.put(x + 1, y + 1 + r, keyText, ATTR.BRIGHT)
        screen.put(x + 5, y + 1 + r, label)
      }
    })
  })

  let used = rows + 1
  if (prefix) {
    // Prefix menus: title on the left of the footer line, then the hint
    const title = `${prefix}  ${menu.title}`
    screen.put(1, y + used, title, ATTR.BRIGHT)
    const hint =
      menu.footer ?? '~Esc~ cancels   dim items arrive in a later phase'
    screen.putMarked(title.length + 5, y + used, hint, ATTR.DIM, ATTR.NORMAL)
    used++
  } else if (menu.footer) {
    screen.putMarked(1, y + used, menu.footer, ATTR.DIM, ATTR.NORMAL)
    used++
  }
  return used
}

export function menuHeight(menu, prefix = null) {
  const rows = Math.max(...menu.columns.map((c) => c.items.length))
  const hasFooter = Boolean(menu.footer || prefix)
  return rows + 1 + (hasFooter ? 1 : 0)
}

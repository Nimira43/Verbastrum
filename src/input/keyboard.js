// Turns browser key events into WordStar-style key tokens:
//   '^K'        Ctrl + letter (also ^[ ^\ ^] ^^ ^_)
//   'a', 'A'    printable characters
//   'ENTER', 'ESC', 'BKSP', 'TAB', 'DEL', 'INS'
//   'UP', 'DOWN', 'LEFT', 'RIGHT', 'HOME', 'END', 'PGUP', 'PGDN'
//   'F1'..'F10'
//   'ALT+P' etc. - reserved for Verbastrum's own monitor controls

const NAMED = {
  Enter: 'ENTER',
  Escape: 'ESC',
  Backspace: 'BKSP',
  Tab: 'TAB',
  Delete: 'DEL',
  Insert: 'INS',
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PGUP',
  PageDown: 'PGDN',
}

const CTRL_PUNCT = {
  BracketLeft: '^[',
  Backslash: '^\\',
  BracketRight: '^]',
  Digit6: '^^',
  Minus: '^_',
}

export function toToken(e) {
  const { code, key } = e

  if (/^F([1-9]|10)$/.test(key)) return key

  if (e.altKey && !e.ctrlKey && /^Key[A-Z]$/.test(code)) {
    return `ALT+${code.slice(3)}`
  }

  if (e.ctrlKey && !e.altKey) {
    if (/^Key[A-Z]$/.test(code)) return `^${code.slice(3)}`
    if (CTRL_PUNCT[code]) return CTRL_PUNCT[code]
  }

  if (NAMED[key]) return NAMED[key]

  if (!e.ctrlKey && !e.altKey && !e.metaKey && key.length === 1) return key

  return null
}

export function attachKeyboard(target, onKey) {
  target.addEventListener('keydown', (e) => {
    const token = toToken(e)
    if (!token) return
    e.preventDefault()
    onKey(token)
  })
}

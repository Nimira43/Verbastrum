// Shorthand: Esc then a key types a stored phrase.
// Built in:  Esc @  today's date (24 December 2026)
//            Esc !  the time (14:05)
//            Esc ?  define or change your own, on A-Z and 0-9
// Yours are kept between sessions. "\n" in a phrase is an Enter.

const KEY = 'verbastrum.shorthand'

const STARTERS = {
  S: 'Yours sincerely,',
  F: 'Yours faithfully,',
}

export function loadShorthand() {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : { ...STARTERS }
  } catch {
    return { ...STARTERS }
  }
}

export function saveShorthand(defs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(defs))
  } catch {
    // not fatal
  }
}

export function expandShorthand(k, defs) {
  const now = new Date()
  if (k === '@') {
    return now.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  }
  if (k === '!') {
    return now.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
    })
  }
  return defs[k] ?? null
}

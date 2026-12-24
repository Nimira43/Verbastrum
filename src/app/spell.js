// The spelling checker's dictionary: British English (Hunspell en_GB, from
// the dictionary-en-gb package, MIT/BSD licensed) driven by nspell.
// It's loaded the first time it's needed. Words you add are kept on
// drive A: in VBWORDS.DCT, one per line, like the old personal dictionaries.

import nspell from 'nspell'

const PERSONAL = 'VBWORDS.DCT'

let speller = null
let loading = null
const ignored = new Set() // "Ignore" lasts for this session

export async function loadSpeller(fs) {
  if (speller) return speller
  if (!loading) {
    loading = (async () => {
      // Bundled as text and fetched on first use, so start-up stays quick.
      // (Copied from dictionary-en-gb; see dict/LICENSE-en-gb.txt.)
      const [{ default: aff }, { default: dic }] = await Promise.all([
        import('./dict/en-gb.aff?raw'),
        import('./dict/en-gb.dic?raw'),
      ])
      const sp = nspell(aff, dic)
      try {
        if (await fs.exists('A', PERSONAL)) {
          const text = new TextDecoder().decode(await fs.read('A', PERSONAL))
          for (const w of text.split(/\r?\n/)) if (w.trim()) sp.add(w.trim())
        }
      } catch {
        // no personal dictionary yet
      }
      speller = sp
      return sp
    })()
  }
  return loading
}

export function isCorrect(word) {
  if (!speller) return true
  if (ignored.has(word.toLowerCase())) return true
  if (/\d/.test(word)) return true // codes, part numbers, dates
  if (word.length === 1) return true
  return speller.correct(word)
}

export function suggest(word) {
  return speller ? speller.suggest(word).slice(0, 6) : []
}

export function ignore(word) {
  ignored.add(word.toLowerCase())
}

export async function addWord(fs, word) {
  speller?.add(word)
  let text = ''
  try {
    if (await fs.exists('A', PERSONAL)) {
      text = new TextDecoder().decode(await fs.read('A', PERSONAL))
    }
  } catch {
    // start a new one
  }
  const words = new Set(text.split(/\r?\n/).filter(Boolean))
  words.add(word)
  const out =
    [...words].sort((a, b) => a.localeCompare(b)).join('\r\n') + '\r\n'
  await fs.write('A', PERSONAL, new TextEncoder().encode(out))
}

// Words in a line of text: letters with inner apostrophes or hyphens.
// Print codes are skipped over. Returns [{ word, col }].
export function wordsIn(text) {
  const out = []
  const re = /[A-Za-zÀ-ÿ]+(?:['’][A-Za-zÀ-ÿ]+)*/g
  let m
  while ((m = re.exec(text))) out.push({ word: m[0], col: m.index })
  return out
}

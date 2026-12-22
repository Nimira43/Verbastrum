// Reading and writing classic DOS word processor files.
//
// Old DOS word processors set the high bit (0x80) on some characters:
//   0x8D 0x0A   soft carriage return (line wrapped by the program)
//   0x0D 0x0A   hard carriage return (you pressed Enter)
//   0xA0        soft space (added by justification)
//   0x1F        soft hyphen
//   0x1A        end of file (^Z)
//   0x01-0x1F   print control codes (^B bold, ^S underline...) - kept as-is
// Any other high-bit character in 0xA1-0xFE is plain ASCII with a flag set.
//
// 0x80-0x9F would mask to control codes, so those are read as IBM
// code page 437 characters instead - that's how Verbastrum stores £, é, ü...

const CP437_HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒ'

const CP437_ENCODE = new Map([...CP437_HIGH].map((ch, i) => [ch, 0x80 + i]))

export function isStorable(ch) {
  const c = ch.charCodeAt(0)
  return (c >= 0x20 && c < 0x7f) || CP437_ENCODE.has(ch)
}

export function decodeDocument(bytes) {
  const lines = []
  let text = ''

  const push = (hard) => {
    lines.push({ text, hard })
    text = ''
  }

  for (let i = 0; i < bytes.length; i++) {
    const raw = bytes[i]
    if (raw === 0x1a) break

    if (raw === 0x8d || raw === 0x0d) {
      if ((bytes[i + 1] & 0x7f) === 0x0a) i++
      push(raw === 0x0d)
      continue
    }
    if (raw >= 0x80 && raw <= 0x9f) {
      text += CP437_HIGH[raw - 0x80]
      continue
    }

    const b = raw & 0x7f
    if (b === 0x0a) {
      push(true)
      continue
    }
    if (raw === 0xa0) {
      text += '\u00a0' // soft space from justification
      continue
    }
    if (b === 0x1f) {
      text += '-'
      continue
    }
    if (b === 0x09) {
      text += ' '.repeat(5 - (text.length % 5))
      continue
    }
    if (b === 0x7f || b === 0x00) continue
    text += String.fromCharCode(b)
  }

  if (text.length || lines.length === 0 || !lines[lines.length - 1].hard) {
    push(true)
  }
  return lines
}

// kind: 'document' writes soft returns and a ^Z;
//       'nondocument' writes a plain DOS text file
export function encodeDocument(lines, kind = 'document') {
  const out = []
  const last = lines.length - 1

  lines.forEach((line, i) => {
    for (const ch of line.text) {
      const c = ch.charCodeAt(0)
      if (c < 0x80) out.push(c)
      else if (ch === '\u00a0') out.push(0xa0)
      else out.push(CP437_ENCODE.get(ch) ?? 0x3f)
    }
    const isFinalEmpty = i === last && line.text === ''
    if (isFinalEmpty) return
    if (line.hard || kind !== 'document') out.push(0x0d, 0x0a)
    else out.push(0x8d, 0x0a)
  })

  if (kind === 'document') out.push(0x1a)
  return new Uint8Array(out)
}

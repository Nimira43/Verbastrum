// Reading classic word processor files.
// Old DOS word processors set the high bit (0x80) on some characters:
//   0x8D 0x0A   soft carriage return (line wrapped by the program)
//   0x0D 0x0A   hard carriage return (you pressed Enter)
//   0xA0        soft space (added by justification)
//   0x1F        soft hyphen
//   0x1A        end of file (^Z)
//   0x01-0x1F   print control codes, shown on screen as ^B, ^S, ...
// Any other character with the high bit set is just that character.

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
      const hard = raw === 0x0d
      if ((bytes[i + 1] & 0x7f) === 0x0a) i++
      push(hard)
      continue
    }

    const b = raw & 0x7f
    if (b === 0x0a) {
      push(true)
      continue
    }
    if (raw === 0xa0) {
      text += ' '
      continue
    }
    if (b === 0x1f) {
      text += '-'
      continue
    }
    if (b === 0x09) {
      text += ' '.repeat(8 - (text.length % 8))
      continue
    }
    if (b < 0x20) {
      text += '^' + String.fromCharCode(b + 64)
      continue
    }
    if (b === 0x7f) continue
    text += String.fromCharCode(b)
  }

  if (text.length || lines.length === 0) push(true)
  return lines
}

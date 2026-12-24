// Merge printing: one master document, many filled-in copies.
//
// Merge dot commands in the master document:
//   .df FILE           the data file - one record per line, fields
//                      separated by commas ("quotes" allow commas inside)
//   .rv a,b,c          names for the fields of each record, in order
//   .av "Prompt",name  ask for a value when printing, for each copy
//   .sv name,value     set a value
//   &name&             is replaced by the value; &name/o& leaves nothing
//                      (not even the line, if it ends up empty) when blank
//
// Each record becomes its own copy, starting on a fresh page numbered 1.

import { dotCommand } from '../editor/layout.js'
import { buildPages } from './pages.js'

export function parseCsvLine(line) {
  const out = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      out.push(field.trim())
      field = ''
    } else field += ch
  }
  out.push(field.trim())
  return out
}

// Looks through the master document for its merge instructions
export function readMaster(lines) {
  const info = { dataFile: null, fields: [], asks: [], sets: {} }
  for (const { text } of lines) {
    const dot = dotCommand(text)
    if (!dot) continue
    if (dot.name === 'df') info.dataFile = dot.arg.trim().toUpperCase() || null
    if (dot.name === 'rv') {
      info.fields = dot.arg
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    }
    if (dot.name === 'av') {
      const m =
        /^"([^"]*)"\s*,\s*(\w+)/.exec(dot.arg) || /^(\w+)$/.exec(dot.arg)
      if (m) {
        const name = (m[2] ?? m[1]).toLowerCase()
        info.asks.push({ prompt: m[2] ? m[1] : `${name}?`, name })
      }
    }
    if (dot.name === 'sv') {
      const [name, ...rest] = dot.arg.split(',')
      if (name) info.sets[name.trim().toLowerCase()] = rest.join(',').trim()
    }
  }
  return info
}

// Data file text -> records (arrays of values). Blank lines are skipped.
export function readRecords(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\x1a.*$/, ''))
    .filter((l) => l.trim())
    .map(parseCsvLine)
}

const MERGE_DOTS = new Set(['df', 'rv', 'av', 'sv'])
const PLACEHOLDER = /&([A-Za-z_]\w*)(\/o)?&/gi

// One copy of the document with the values filled in
export function fillIn(lines, values) {
  const out = []
  for (const line of lines) {
    const dot = dotCommand(line.text)
    if (dot && MERGE_DOTS.has(dot.name)) continue
    let blankOptional = false
    const text = line.text.replace(PLACEHOLDER, (_, name, optional) => {
      const v = values[name.toLowerCase()]
      if (v === undefined || v === '') {
        if (optional) {
          blankOptional = true
          return ''
        }
        return v === undefined ? `&${name}&` : ''
      }
      return v
    })
    // An optional field that left its line empty takes the line with it
    if (blankOptional && text.trim() === '') continue
    out.push({ ...line, text })
  }
  return out
}

// All copies' pages, each copy starting afresh
export function mergePages(lines, valueSets) {
  const pages = []
  valueSets.forEach((values, i) => {
    for (const p of buildPages(fillIn(lines, values))) {
      pages.push({ ...p, copy: i + 1 })
    }
  })
  return pages
}

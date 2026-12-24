// The disk drives. In Electron they're real folders:
//   Documents/Verbastrum/A  and  Documents/Verbastrum/B
// Running in a plain browser (npm run dev:browser) they live in localStorage.

import { WELCOME_TEXT } from './welcome.js'

export const DRIVES = ['A', 'B']

const NAME_RE =
  /^[A-Z0-9_\-$!#%&'(){}@^~]{1,8}(\.[A-Z0-9_\-$!#%&'(){}@^~]{0,3})?$/

// Accepts 'LETTER.DOC' or 'B:LETTER.DOC'
export function parseFileSpec(input, defaultDrive) {
  const s = String(input).trim().toUpperCase()
  const m = /^([A-Z]):(.*)$/.exec(s)
  const drive = m ? m[1] : defaultDrive
  const name = m ? m[2] : s
  if (!DRIVES.includes(drive)) return { error: `Drive ${drive}: not ready` }
  if (!NAME_RE.test(name))
    return { error: `Invalid file name: ${name || '(blank)'}` }
  return { drive, name }
}

class ElectronFs {
  constructor(api) {
    this.api = api
    this.kind = 'disk'
  }
  list(drive) {
    return this.api.list(drive)
  }
  exists(drive, name) {
    return this.api.exists(drive, name)
  }
  async read(drive, name) {
    return new Uint8Array(await this.api.read(drive, name))
  }
  write(drive, name, bytes) {
    return this.api.write(drive, name, bytes)
  }
  rename(drive, from, to) {
    return this.api.rename(drive, from, to)
  }
  copy(fromDrive, from, toDrive, to) {
    return this.api.copy(fromDrive, from, toDrive, to)
  }
  remove(drive, name) {
    return this.api.remove(drive, name)
  }
  isProtected(drive, name) {
    return this.api.isProtected(drive, name)
  }
  protect(drive, name, on) {
    return this.api.protect(drive, name, on)
  }
}

class BrowserFs {
  constructor() {
    this.kind = 'browser'
  }
  key(drive) {
    return `verbastrum.drive.${drive}`
  }
  load(drive) {
    try {
      return JSON.parse(localStorage.getItem(this.key(drive)) ?? '{}')
    } catch {
      return {}
    }
  }
  store(drive, files) {
    localStorage.setItem(this.key(drive), JSON.stringify(files))
  }
  async list(drive) {
    const files = this.load(drive)
    return Object.keys(files)
      .sort()
      .map((name) => ({ name, size: atob(files[name]).length }))
  }
  async exists(drive, name) {
    return name in this.load(drive)
  }
  async read(drive, name) {
    const b64 = this.load(drive)[name]
    if (b64 === undefined) throw new Error('File not found')
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  }
  async write(drive, name, bytes) {
    const files = this.load(drive)
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    files[name] = btoa(bin)
    this.store(drive, files)
    return true
  }
  async rename(drive, from, to) {
    const files = this.load(drive)
    if (!(from in files)) throw new Error('File not found')
    if (to in files) throw new Error('File exists')
    files[to] = files[from]
    delete files[from]
    this.store(drive, files)
    return true
  }
  async copy(fromDrive, from, toDrive, to) {
    const bytes = await this.read(fromDrive, from)
    return this.write(toDrive, to, bytes)
  }
  async remove(drive, name) {
    const files = this.load(drive)
    if (!(name in files)) throw new Error('File not found')
    delete files[name]
    this.store(drive, files)
    return true
  }
  protectedSet() {
    try {
      return new Set(
        JSON.parse(localStorage.getItem('verbastrum.protected') ?? '[]'),
      )
    } catch {
      return new Set()
    }
  }
  async isProtected(drive, name) {
    return this.protectedSet().has(`${drive}:${name}`)
  }
  async protect(drive, name, on) {
    const set = this.protectedSet()
    if (on) set.add(`${drive}:${name}`)
    else set.delete(`${drive}:${name}`)
    localStorage.setItem('verbastrum.protected', JSON.stringify([...set]))
    return true
  }
}

export async function createFileSystem() {
  const fs = window.verbastrum
    ? new ElectronFs(window.verbastrum)
    : new BrowserFs()

  // First run: put a welcome document on drive A:
  try {
    if (!localStorage.getItem('verbastrum.seeded')) {
      const files = await fs.list('A')
      if (files.length === 0) {
        const text = WELCOME_TEXT.replace(/\n/g, '\r\n') + '\x1a'
        await fs.write('A', 'WELCOME.DOC', new TextEncoder().encode(text))
      }
      localStorage.setItem('verbastrum.seeded', '1')
    }
  } catch {
    // not fatal
  }

  return fs
}

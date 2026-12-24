// Verbastrum - Electron main process
// Owns the window and the "disk drives" (real folders on your machine).

const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')

const DEV_URL = process.env.VITE_DEV_SERVER_URL
const DRIVES = ['A', 'B']

// DOS 8.3 file names, upper case
const NAME_RE =
  /^[A-Z0-9_\-$!#%&'(){}@^~]{1,8}(\.[A-Z0-9_\-$!#%&'(){}@^~]{0,3})?$/

let win = null

const rootDir = () => path.join(app.getPath('documents'), 'Verbastrum')
const driveDir = (drive) => path.join(rootDir(), checkDrive(drive))

function checkDrive(drive) {
  const d = String(drive).toUpperCase()
  if (!DRIVES.includes(d)) throw new Error(`Invalid drive ${drive}`)
  return d
}

function checkName(name) {
  const n = String(name).toUpperCase()
  if (!NAME_RE.test(n)) throw new Error(`Invalid file name ${name}`)
  return n
}

// Case-insensitive lookup so files made outside Verbastrum still show up
async function findEntry(drive, name) {
  const dir = driveDir(drive)
  const wanted = checkName(name)
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const hit = entries.find((e) => e.isFile() && e.name.toUpperCase() === wanted)
  return hit ? path.join(dir, hit.name) : null
}

async function ensureDrives() {
  for (const d of DRIVES) {
    await fs.mkdir(path.join(rootDir(), d), { recursive: true })
  }
}

function registerFileSystem() {
  ipcMain.handle('fs:list', async (_e, drive) => {
    const entries = await fs.readdir(driveDir(drive), { withFileTypes: true })
    const files = []
    for (const e of entries) {
      const upper = e.name.toUpperCase()
      if (!e.isFile() || !NAME_RE.test(upper)) continue
      const stat = await fs.stat(path.join(driveDir(drive), e.name))
      files.push({ name: upper, size: stat.size })
    }
    return files.sort((a, b) => a.name.localeCompare(b.name))
  })

  ipcMain.handle('fs:exists', async (_e, drive, name) => {
    return (await findEntry(drive, name)) !== null
  })

  ipcMain.handle('fs:read', async (_e, drive, name) => {
    const p = await findEntry(drive, name)
    if (!p) throw new Error('File not found')
    return new Uint8Array(await fs.readFile(p))
  })

  ipcMain.handle('fs:write', async (_e, drive, name, bytes) => {
    const p =
      (await findEntry(drive, name)) ??
      path.join(driveDir(drive), checkName(name))
    await fs.writeFile(p, Buffer.from(bytes))
    return true
  })

  ipcMain.handle('fs:rename', async (_e, drive, from, to) => {
    const src = await findEntry(drive, from)
    if (!src) throw new Error('File not found')
    if (await findEntry(drive, to)) throw new Error('File exists')
    await fs.rename(src, path.join(driveDir(drive), checkName(to)))
    return true
  })

  ipcMain.handle('fs:copy', async (_e, fromDrive, from, toDrive, to) => {
    const src = await findEntry(fromDrive, from)
    if (!src) throw new Error('File not found')
    const dest =
      (await findEntry(toDrive, to)) ??
      path.join(driveDir(toDrive), checkName(to))
    await fs.copyFile(src, dest)
    return true
  })

  // C on the Opening Menu: the file's read-only flag
  ipcMain.handle('fs:isProtected', async (_e, drive, name) => {
    const p = await findEntry(drive, name)
    if (!p) return false
    return ((await fs.stat(p)).mode & 0o200) === 0
  })

  ipcMain.handle('fs:protect', async (_e, drive, name, on) => {
    const p = await findEntry(drive, name)
    if (!p) throw new Error('File not found')
    await fs.chmod(p, on ? 0o444 : 0o666)
    return true
  })

  ipcMain.handle('fs:remove', async (_e, drive, name) => {
    const p = await findEntry(drive, name)
    if (!p) throw new Error('File not found')
    await fs.unlink(p)
    return true
  })

  // ---------- printing ----------
  // The page HTML is loaded into a hidden window with scripts switched off,
  // then sent to the Windows print dialog or saved as a PDF.

  async function pageWindow(html) {
    const w = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, javascript: false },
    })
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    return w
  }

  ipcMain.handle('print:printer', async (_e, html, copies) => {
    const w = await pageWindow(String(html))
    return new Promise((resolve) => {
      w.webContents.print(
        {
          silent: false,
          printBackground: false,
          copies: Math.max(1, Math.min(99, Number(copies) || 1)),
          pageSize: 'A4',
          margins: { marginType: 'none' },
        },
        (ok, reason) => {
          w.destroy()
          resolve({
            ok,
            reason: ok
              ? ''
              : reason === 'cancelled'
                ? 'cancelled'
                : String(reason),
          })
        },
      )
    })
  })

  ipcMain.handle('print:pdf', async (_e, html, suggested) => {
    const name = /^[A-Z0-9_\-]{1,8}\.PDF$/.test(String(suggested))
      ? suggested
      : 'PRINTOUT.PDF'
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save the printout as a PDF',
      defaultPath: path.join(rootDir(), name),
      filters: [{ name: 'PDF document', extensions: ['pdf'] }],
    })
    if (canceled || !filePath) return { ok: false }
    const w = await pageWindow(String(html))
    try {
      const data = await w.webContents.printToPDF({
        pageSize: 'A4',
        printBackground: false,
        preferCSSPageSize: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      })
      await fs.writeFile(filePath, data)
      return { ok: true, path: filePath }
    } finally {
      w.destroy()
    }
  })

  ipcMain.handle('app:quit', () => app.quit())
  ipcMain.handle('app:fullscreen', () => {
    if (win) win.setFullScreen(!win.isFullScreen())
  })
  ipcMain.handle('app:root', () => rootDir())
}

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 900,
    minWidth: 640,
    minHeight: 480,
    useContentSize: true,
    backgroundColor: '#000000',
    title: 'Verbastrum',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })

  // Keys Electron would normally swallow are ours now - except these two
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen())
      event.preventDefault()
    } else if (DEV_URL && input.key === 'F12') {
      win.webContents.toggleDevTools()
      event.preventDefault()
    }
  })

  // Never navigate away or open new windows
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  win.once('ready-to-show', () => win.show())

  if (DEV_URL) win.loadURL(DEV_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

// No application menu = no accelerators stealing Ctrl+W, Ctrl+R, Ctrl+Q...
Menu.setApplicationMenu(null)

app.whenReady().then(async () => {
  await ensureDrives()
  registerFileSystem()
  createWindow()
})

app.on('window-all-closed', () => app.quit())

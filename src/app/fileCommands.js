// File commands shared by the Opening Menu and the editor (^KO ^KE ^KJ ^KL).
// Each takes a context: { app, dialog, protect } where protect is an
// optional { drive, name } that must not be renamed or deleted (the file
// being edited).

import { parseFileSpec } from '../fs/index.js'

export async function askFile(ctx, label) {
  const answer = await ctx.dialog.ask(label)
  if (!answer) return null
  const spec = parseFileSpec(answer, ctx.app.state.drive)
  if (spec.error) {
    await ctx.dialog.message(spec.error)
    return null
  }
  return spec
}

const same = (a, b) => a && b && a.drive === b.drive && a.name === b.name

export async function changeDrive(ctx) {
  const { app, dialog } = ctx
  const answer = await dialog.ask(
    `Logged drive is ${app.state.drive}:  -  new drive?`,
    { hint: 'plain' },
  )
  if (!answer) return
  const d = answer.replace(':', '').trim()
  if (!['A', 'B'].includes(d)) return dialog.message(`Drive ${d}: not ready`)
  app.state.drive = d
  await app.refreshDirectory()
}

export async function renameFile(ctx) {
  const { app, dialog } = ctx
  const from = await askFile(ctx, 'File to rename?')
  if (!from) return
  if (same(from, ctx.protect)) {
    return dialog.message(
      "That's the file you're editing - it can't be renamed now.",
    )
  }
  if (!(await app.fs.exists(from.drive, from.name))) {
    return dialog.message(`Can't find ${from.drive}:${from.name}.`)
  }
  if (await app.fs.isProtected(from.drive, from.name)) {
    return dialog.message(`${from.drive}:${from.name} is protected.`)
  }
  const to = await askFile(ctx, `Rename ${from.name} to?`)
  if (!to) return
  if (to.drive !== from.drive) {
    return dialog.message('Rename stays on one drive. Copy it across instead.')
  }
  if (await app.fs.exists(to.drive, to.name)) {
    return dialog.message(`${to.drive}:${to.name} already exists.`)
  }
  await app.fs.rename(from.drive, from.name, to.name)
  await app.refreshDirectory()
}

export async function copyFile(ctx) {
  const { app, dialog } = ctx
  const from = await askFile(ctx, 'File to copy from?')
  if (!from) return
  if (!(await app.fs.exists(from.drive, from.name))) {
    return dialog.message(`Can't find ${from.drive}:${from.name}.`)
  }
  const to = await askFile(ctx, `Copy ${from.name} to?`)
  if (!to) return
  if (same(from, to))
    return dialog.message("A file can't be copied onto itself.")
  if (same(to, ctx.protect)) {
    return dialog.message("That's the file you're editing - pick another name.")
  }
  if (await app.fs.exists(to.drive, to.name)) {
    if (await app.fs.isProtected(to.drive, to.name)) {
      return dialog.message(`${to.drive}:${to.name} is protected.`)
    }
    const ok = await dialog.confirm(`${to.drive}:${to.name} exists. Overwrite?`)
    if (!ok) return
  }
  await app.fs.copy(from.drive, from.name, to.drive, to.name)
  await app.refreshDirectory()
}

export async function deleteFile(ctx) {
  const { app, dialog } = ctx
  const spec = await askFile(ctx, 'File to delete?')
  if (!spec) return
  if (same(spec, ctx.protect)) {
    return dialog.message(
      "That's the file you're editing - it can't be deleted now.",
    )
  }
  if (!(await app.fs.exists(spec.drive, spec.name))) {
    return dialog.message(`Can't find ${spec.drive}:${spec.name}.`)
  }
  if (await app.fs.isProtected(spec.drive, spec.name)) {
    return dialog.message(`${spec.drive}:${spec.name} is protected.`)
  }
  const ok = await dialog.confirm(`Delete ${spec.drive}:${spec.name} for good?`)
  if (!ok) return
  await app.fs.remove(spec.drive, spec.name)
  await app.refreshDirectory()
}

export async function protectFile(ctx) {
  const { app, dialog } = ctx
  const spec = await askFile(ctx, 'File to protect or unprotect?')
  if (!spec) return
  if (!(await app.fs.exists(spec.drive, spec.name))) {
    return dialog.message(`Can't find ${spec.drive}:${spec.name}.`)
  }
  const now = await app.fs.isProtected(spec.drive, spec.name)
  const ok = await dialog.confirm(
    now
      ? `${spec.drive}:${spec.name} is protected. Unprotect it?`
      : `Protect ${spec.drive}:${spec.name}, so it can't be changed or deleted?`,
  )
  if (!ok) return
  await app.fs.protect(spec.drive, spec.name, !now)
  await app.refreshDirectory()
}

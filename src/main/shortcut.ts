import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { APP_NAME } from '@shared/appNames'

export interface ShortcutResult {
  ok: boolean
  path?: string
  error?: string
}

const AUMID = 'com.nihil.notula'
const LINK_NAME = `${APP_NAME}.lnk`
const APP_EXE = `${APP_NAME}.exe`

interface LinkTarget {
  target: string
  args: string
  cwd: string
  icon: string
}

/**
 * What a Notula shortcut should launch. In dev, an installed copy wins
 * over the dev Electron so a shortcut made while hacking still works after
 * the dev server stops.
 */
function resolveLinkTarget(): LinkTarget {
  const devIcon = path.join(app.getAppPath(), 'resources', 'icon.ico')
  if (app.isPackaged) {
    return {
      target: process.execPath,
      args: '',
      cwd: path.dirname(process.execPath),
      icon: path.join(process.resourcesPath, 'icon.ico')
    }
  }

  const installedExe = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Programs', APP_NAME, APP_EXE)
    : null
  if (installedExe && fs.existsSync(installedExe)) {
    const dir = path.dirname(installedExe)
    const icon = path.join(dir, 'resources', 'icon.ico')
    return {
      target: installedExe,
      args: '',
      cwd: dir,
      icon: fs.existsSync(icon) ? icon : devIcon
    }
  }

  return {
    target: process.execPath,
    args: `"${app.getAppPath()}"`,
    cwd: path.dirname(process.execPath),
    icon: devIcon
  }
}

function writeLink(linkPath: string, t: LinkTarget): boolean {
  return shell.writeShortcutLink(linkPath, fs.existsSync(linkPath) ? 'replace' : 'create', {
    target: t.target,
    args: t.args,
    cwd: t.cwd,
    icon: t.icon,
    iconIndex: 0,
    description: APP_NAME,
    appUserModelId: AUMID
  })
}

function startMenuDir(): string {
  return path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
}

export function createQuickNoteDesktopShortcut(): Promise<ShortcutResult> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: 'Shortcuts are only supported on Windows.' })
      return
    }

    try {
      const t = resolveLinkTarget()
      const desktop = app.getPath('desktop')
      const shortcutPath = path.join(desktop, LINK_NAME)
      const success = writeLink(shortcutPath, t)

      // Also create or update in Start Menu Programs so Windows Search indexes it
      try {
        writeLink(path.join(startMenuDir(), LINK_NAME), t)
      } catch {
        // Start Menu is optional
      }

      if (success) {
        resolve({ ok: true, path: shortcutPath })
        return
      }

      // Fallback via PowerShell WScript.Shell COM
      const q = (s: string): string => s.replace(/'/g, "''")
      const script = `
        $ws = New-Object -ComObject WScript.Shell
        $s = $ws.CreateShortcut('${q(shortcutPath)}')
        $s.TargetPath = '${q(t.target)}'
        $s.Arguments = '${q(t.args)}'
        $s.WorkingDirectory = '${q(t.cwd)}'
        $s.IconLocation = '${q(t.icon)},0'
        $s.Description = '${q(APP_NAME)}'
        $s.Save()
      `
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], (err) => {
        if (err) resolve({ ok: false, error: err.message })
        else resolve({ ok: true, path: shortcutPath })
      })
    } catch (err) {
      resolve({ ok: false, error: String(err) })
    }
  })
}

export function ensureQuickNoteStartMenuShortcut(): void {
  if (process.platform !== 'win32') return
  try {
    writeLink(path.join(startMenuDir(), LINK_NAME), resolveLinkTarget())
  } catch {
    // Non-fatal
  }
}

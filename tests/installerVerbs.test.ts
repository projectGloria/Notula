import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { TEXT_EXTENSIONS } from '../src/shared/textFiles'

// The NSIS script can't import TypeScript, so the extension list lives in two
// places. This pins them together: registering an extension Notula refuses
// would open an error, and a missing one is a silently absent "Open with" entry.
const nsh = fs.readFileSync(path.join(__dirname, '..', 'resources', 'installer.nsh'), 'utf8')

const exts = [...nsh.matchAll(/^\s*!insertmacro \$\{PER_EXT\} (\S+)\s*$/gm)].map((m) => m[1])

describe('installer registration of Notula', () => {
  it('covers exactly TEXT_EXTENSIONS', () => {
    expect([...exts].sort()).toEqual([...TEXT_EXTENSIONS].sort())
  })

  it('lists no extension twice', () => {
    expect(new Set(exts).size).toBe(exts.length)
  })

  it('opens files through Notula.exe with the path quoted', () => {
    expect(nsh).toContain(`!define NOTULA_EXE "Notula.exe"`)
    // Plain string: `${...}` here is NSIS syntax, not a JS interpolation.
    expect(nsh).toContain('\'"$INSTDIR\\${NOTULA_EXE}" "%1"\'')
  })

  it('only offers itself — never writes an extension default', () => {
    // A default value on Software\Classes\.ext would hijack the user's choice.
    expect(nsh).not.toMatch(/WriteRegStr SHCTX "Software\Classes\\.\$\{EXT\}" ""/)
  })

  it('is installed and uninstalled', () => {
    expect(nsh).toMatch(/!macro customInstall[\s\S]*NotulaAppAdd[\s\S]*NotulaExtsForEach NotulaExtAdd[\s\S]*!macroend/)
    expect(nsh).toMatch(/!macro customUnInstall[\s\S]*NotulaExtsForEach NotulaExtRemove[\s\S]*NotulaAppRemove[\s\S]*!macroend/)
  })
})

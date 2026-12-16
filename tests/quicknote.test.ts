import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { SessionCache } from '../src/main/cache'
import { launchArgsFrom } from '../src/main/paths'
import { parseSession, type Session } from '../src/shared/quicknoteSession'

const dirs: string[] = []
async function temp(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notula-test-'))
  dirs.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })))
})

const session: Session = {
  version: 1,
  buffers: [
    { id: 'one', createdAt: 1, updatedAt: 1, text: 'unfinished sentence', cursor: 7 },
    { id: 'two', createdAt: 2, updatedAt: 3, text: 'second draft', cursor: 4 }
  ]
}

describe('Quick Note persistence', () => {
  it('restores multiple drafts and cursor positions after reopening', async () => {
    const file = path.join(await temp(), 'cache', 'session.json')
    await new SessionCache(file).write(session)
    expect(await new SessionCache(file).load()).toEqual(session)
  })
  it('restores scroll offsets alongside drafts from older sessions', async () => {
    const cache = new SessionCache(path.join(await temp(), 'session.json'))
    const scrolled = { ...session.buffers[0], scrollTop: 560, scrollLeft: 80 }
    await cache.write({ version: 1, buffers: [scrolled, session.buffers[1]] })
    expect((await cache.load()).buffers).toEqual([scrolled, session.buffers[1]])
    expect(() => parseSession({
      version: 1, buffers: [{ ...scrolled, scrollTop: -1 }]
    })).toThrow()
  })
  it('serializes snapshots so an older write cannot replace the latest', async () => {
    const cache = new SessionCache(path.join(await temp(), 'session.json'))
    await Promise.all([cache.write(session), cache.write({ version: 1, buffers: [] })])
    expect((await cache.load()).buffers).toEqual([])
  })
  it('reports a corrupt cache without replacing it', async () => {
    const file = path.join(await temp(), 'session.json')
    await fs.writeFile(file, '{broken')
    await expect(new SessionCache(file).load()).rejects.toThrow()
    expect(await fs.readFile(file, 'utf8')).toBe('{broken')
  })
  it('can retry after a filesystem failure', async () => {
    const dir = await temp()
    const parent = path.join(dir, 'cache')
    await fs.writeFile(parent, 'blocked')
    const cache = new SessionCache(path.join(parent, 'session.json'))
    await expect(cache.write(session)).rejects.toThrow()
    await fs.unlink(parent)
    await cache.write(session)
    expect(await cache.load()).toEqual(session)
  })
  it('rejects duplicate buffers and invalid cursor positions', () => {
    expect(() => parseSession({ version: 1, buffers: [session.buffers[0], session.buffers[0]] })).toThrow()
    expect(() => parseSession({ version: 1, buffers: [{ ...session.buffers[0], cursor: 999 }] })).toThrow()
  })
})

describe('launch arguments on the command line', () => {
  it('skips the binary, and one more when not packaged', () => {
    expect(launchArgsFrom(['Notula.exe', 'a.txt'], true)).toEqual(['a.txt'])
    expect(launchArgsFrom(['electron.exe', '.', 'a.txt'], false)).toEqual(['a.txt'])
  })

  it('ignores switches so Chromium flags never look like a file', () => {
    expect(launchArgsFrom(['Notula.exe', '--no-sandbox', 'a.md'], true)).toEqual(['a.md'])
    const forwarded = ['electron.exe', '--allow-file-access-from-files', '--source-app-id', 'main.js', 'Project Notes']
    expect(launchArgsFrom(forwarded, false)).toEqual(['Project Notes'])
  })

  it('passes folder names with spaces or extensions through to the filesystem', () => {
    const argv = ['Notula.exe', 'Project Notes', 'Archive.png', 'a.md']
    expect(launchArgsFrom(argv, true)).toEqual(['Project Notes', 'Archive.png', 'a.md'])
  })
})

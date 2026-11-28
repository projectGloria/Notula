import path from 'node:path'
import { isTextDocumentPath } from '@shared/textFiles'

/** Windows paths differ only by case, so compare them folded there. */
const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)

/** True when two absolute paths point at the same place. */
export function samePath(a: string, b: string): boolean {
  return fold(path.resolve(a)) === fold(path.resolve(b))
}

/**
 * File arguments on a command line, in the order the OS gave them.
 *
 * Electron shifts argv by one when the app is not packaged, because the app
 * directory sits between the binary and the real arguments. Switches are
 * dropped so Chromium's own flags never look like a file.
 */
export function documentArgsFrom(argv: string[], packaged: boolean): string[] {
  return argv
    .slice(packaged ? 1 : 2)
    .filter((arg) => !!arg && !arg.startsWith('-') && isTextDocumentPath(arg))
}

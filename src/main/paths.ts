import path from 'node:path'

/** Windows paths differ only by case, so compare them folded there. */
const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)

/** True when two absolute paths point at the same place. */
export function samePath(a: string, b: string): boolean {
  return fold(path.resolve(a)) === fold(path.resolve(b))
}

/**
 * File and folder arguments on a command line, in the order the OS gave them.
 *
 * Electron shifts argv by one when the app is not packaged, because the app
 * entry point sits between the binary and the real arguments. Electron can
 * prepend Chromium switches to the forwarded second-instance arguments.
 */
export function launchArgsFrom(argv: string[], packaged: boolean): string[] {
  return argv
    .slice(1)
    .filter((arg) => !!arg && !arg.startsWith('-'))
    .slice(packaged ? 0 : 1)
}

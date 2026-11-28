/**
 * Naming for untitled notes saved via Save As.
 *
 * Pure and filesystem-safe on Windows, where a colon is not a legal filename
 * character — which rules out the obvious `HH:mm`.
 */
export function quickNoteName(date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  const yyyy = date.getFullYear()
  const mm = pad(date.getMonth() + 1)
  const dd = pad(date.getDate())
  const hh = pad(date.getHours())
  const min = pad(date.getMinutes())
  const ss = pad(date.getSeconds())
  return `Note ${yyyy}-${mm}-${dd} ${hh}-${min}-${ss}`
}

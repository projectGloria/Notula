import type { ThemedToken } from '@shikijs/core'
import { baseName } from '../shared/textFiles'
import { GLORIA_PRESETS } from '../shared/quicknoteTheme'

interface HighlightResult {
  id: number
  lines?: ThemedToken[][]
  glow?: Record<string, string>
}

type SyntaxToken = Pick<ThemedToken, 'content' | 'color'>
type SyntaxLine = { text: string; tokens: SyntaxToken[]; element: HTMLSpanElement }

function editLineTokens(line: SyntaxLine, next: string): SyntaxToken[] {
  const before = line.text
  let start = 0
  let oldEnd = before.length
  let newEnd = next.length
  while (start < oldEnd && start < newEnd && before[start] === next[start]) start++
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === next[newEnd - 1]) {
    oldEnd--
    newEnd--
  }

  const replacement = next.slice(start, newEnd)
  const tokens: SyntaxToken[] = []
  function append(content: string, color?: string): void {
    if (!content) return
    const last = tokens.at(-1)
    if (last && last.color === color) last.content += content
    else tokens.push({ content, color })
  }

  let offset = 0
  let inserted = false
  for (const token of line.tokens) {
    const end = offset + token.content.length
    if (offset < start) append(token.content.slice(0, start - offset), token.color)
    if (!inserted && end >= start) {
      const withinToken = offset <= start && start < end && oldEnd <= end
      append(replacement, withinToken ? token.color : undefined)
      inserted = true
    }
    if (end > oldEnd) append(token.content.slice(Math.max(0, oldEnd - offset)), token.color)
    offset = end
  }
  if (!inserted) append(replacement)
  return tokens
}

export function createGloriaSyntax(editor: HTMLTextAreaElement) {
  const backdrop = document.querySelector<HTMLElement>('#syntax-backdrop')!
  const syntax = document.querySelector<HTMLElement>('#syntax')!
  let worker: Worker | undefined
  let requestId = 0
  let timer: ReturnType<typeof setTimeout>
  let previous: { text: string; theme: string; path: string | null } | undefined
  let rows: SyntaxLine[] = []
  let shadows: Record<string, string> = {}

  function syncScroll(): void {
    if (!editor.classList.contains('syntax-colored') || editor.clientHeight === 0) return
    backdrop.style.right = `${editor.offsetWidth - editor.clientWidth}px`
    backdrop.style.bottom = `${editor.offsetHeight - editor.clientHeight}px`
    backdrop.scrollTop = editor.scrollTop
    backdrop.scrollLeft = editor.scrollLeft
  }

  function paintLine(line: SyntaxLine, tokens: SyntaxToken[]): void {
    if (line.tokens.length === tokens.length && line.tokens.every((token, index) =>
      token.content === tokens[index].content && token.color === tokens[index].color
    )) return
    line.tokens = tokens
    line.element.replaceChildren(...tokens.map((token) => {
      if (!token.color || token.color.toLowerCase() === '#fefefe') return document.createTextNode(token.content)
      const span = document.createElement('span')
      span.textContent = token.content
      span.style.color = token.color
      span.style.textShadow = shadows[token.color.toLowerCase()] ?? ''
      return span
    }))
  }

  // Update the text immediately, reusing the DOM and colors of unchanged lines
  // while the worker produces a new tokenization.
  function alignLines(text: string): void {
    const lines = text.split('\n')
    let first = 0
    let oldEnd = rows.length
    let newEnd = lines.length
    while (first < oldEnd && first < newEnd && rows[first].text === lines[first]) first++
    while (oldEnd > first && newEnd > first && rows[oldEnd - 1].text === lines[newEnd - 1]) {
      oldEnd--
      newEnd--
    }
    const reusedEnd = Math.min(oldEnd, newEnd)
    for (let i = first; i < reusedEnd; i++) {
      const row = rows[i]
      if (row.text === lines[i]) continue
      paintLine(row, editLineTokens(row, lines[i]))
      row.text = lines[i]
    }
    const inserted = lines.slice(reusedEnd, newEnd).map((text) => {
      const element = document.createElement('span')
      element.className = 'syntax-line'
      element.textContent = text
      return { element, text, tokens: text ? [{ content: text }] : [] }
    })
    for (let i = reusedEnd; i < oldEnd; i++) rows[i].element.remove()
    const anchor = rows[oldEnd]?.element ?? null
    if (inserted.length) {
      const fragment = document.createDocumentFragment()
      for (const row of inserted) fragment.append(row.element)
      syntax.insertBefore(fragment, anchor)
    }
    if (reusedEnd !== oldEnd || inserted.length) {
      rows = rows.slice(0, reusedEnd).concat(inserted, rows.slice(oldEnd))
    }
  }

  function render({ data }: MessageEvent<HighlightResult>): void {
    const { id, lines, glow } = data
    if (id !== requestId || !lines || !previous) return
    shadows = glow ?? {}
    if (!rows.length) alignLines(previous.text)
    rows.forEach((row, index) => {
      const tokens = lines[index] ?? []
      if (tokens.map((token) => token.content).join('') === row.text) paintLine(row, tokens)
    })
    if (!editor.classList.contains('syntax-colored')) editor.classList.add('syntax-colored')
    syncScroll()
  }

  function update(path: string | null = null): void {
    const text = editor.value
    const theme = document.documentElement.dataset.gloriaPreset ?? ''
    if (previous?.text === text && previous.theme === theme && previous.path === path) return
    const sameDocument = previous?.path === path && previous.theme === theme
    previous = { text, theme, path }
    clearTimeout(timer)
    const id = ++requestId
    const name = path ? baseName(path).toLowerCase() : ''
    const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
    const eligible = GLORIA_PRESETS.has(theme) && !!extension && text.length <= 200_000
    if (rows.length && (!sameDocument || !eligible)) {
      editor.classList.remove('syntax-colored')
      syntax.replaceChildren()
      rows = []
      shadows = {}
    }
    if (!eligible) return
    if (rows.length) {
      alignLines(text)
      syncScroll()
    }
    if (!text) return
    timer = setTimeout(() => {
      if (!worker) {
        worker = new Worker(new URL('./gloriaSyntax.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = render
      }
      worker.postMessage({ id, text, theme, extension })
    }, 60)
  }

  new ResizeObserver(syncScroll).observe(editor)
  return { update, syncScroll }
}

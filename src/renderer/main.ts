import './style.css'
import { marked } from 'marked'
import type { Draft, FileDocument, FileOpenResult, FileSaveResult, LaunchTargets, QuickApi, Session } from '../shared/quicknoteSession'
import { draftTitle, isDirty } from '../shared/quicknoteSession'
import { baseName, encodingLabel, eolLabel, type Eol } from '../shared/textFiles'
import { APP_NAME } from '../shared/appNames'

// Window and title-bar suffix; one const so the four call sites can't drift.
const TITLE_SUFFIX = ` - ${APP_NAME}`
import { initTheme } from './themeManager'
import { initShortcuts, getShortcuts, matchesShortcut } from './shortcutManager'
import { FindReplaceController } from './findReplace'
import { buildSettingsModal, type SettingsPage } from './settingsManager'
import { createFolderSidebar } from './folderSidebar'
import { createGloriaSyntax } from './gloriaSyntax'
import { createFileIcon, defaultFileIcon, fileIconForPath } from './fileIcons'
import { initScrollbarVisibility } from './scrollbarVisibility'
import { initEditorCommands } from './editorCommands'

declare global {
  interface Window {
    quicknote: QuickApi
  }
}

const api = window.quicknote
const editor = document.querySelector<HTMLTextAreaElement>('#editor')!
const tabs = document.querySelector<HTMLDivElement>('#drafts')!
const status = document.querySelector<HTMLElement>('#status')!
const modalContainer = document.querySelector<HTMLDivElement>('#modal-container')!
const readModeBtn = document.querySelector<HTMLButtonElement>('#read-mode-btn')!
const readerWrap = document.querySelector<HTMLDivElement>('#reader-wrap')!
const reader = document.querySelector<HTMLElement>('#reader')!
const gutter = document.querySelector<HTMLElement>('#gutter')!
const editorWrap = document.querySelector<HTMLElement>('#editor-wrap')!
const openFolderButton = document.querySelector<HTMLButtonElement>('#open-folder')!
const commandButton = document.querySelector<HTMLButtonElement>('#command-trigger')!
const settingsButton = document.querySelector<HTMLButtonElement>('#settings-btn')!
const folderSidebar = createFolderSidebar(api.listFolder, pathKey, openSidebarFile, () => {
  closeFolder()
  if (openFolderButton.getClientRects().length) openFolderButton.focus()
  else commandButton.focus()
})
const syntax = createGloriaSyntax(editor)

let readMode = false
let session: Session = { version: 1, buffers: [] }
const emptyFolder: Draft = { id: '', text: '', cursor: 0, createdAt: 0, updatedAt: 0 }
let active = emptyFolder
let displayed: Draft | undefined
let workspace: { path: string; tabs: Set<Draft>; previousTab: Draft; request: number } | undefined
const readerPositions = new WeakMap<Draft, number>()
let loaded = false
let busy = false
let timer: ReturnType<typeof setTimeout>
let writes = Promise.resolve()
let saving: Promise<void> | undefined
let launchQueue = Promise.resolve()

/**
 * What a brand-new note is written with.
 *
 * A file that came off disk keeps its own ending — that is the whole point of
 * `Draft.eol` — but a draft that has never been saved has to pick one, and on
 * Windows picking LF would produce files that look like a single line in
 * Notepad. An opened file is never affected by this.
 */
const DEFAULT_EOL: Eol = /Windows/i.test(navigator.userAgent) ? 'crlf' : 'lf'

// Initialize subsystems
initTheme()
initShortcuts()
initScrollbarVisibility()
initEditorCommands(commandButton)
status.onpointerenter = () => {
  status.title = status.scrollWidth > status.clientWidth ? status.textContent ?? '' : ''
}

type Edit = { start: number; removed: string; inserted: string; cursor: number }
const histories = new WeakMap<Draft, { undo: Edit[]; redo: Edit[] }>()
function history(draft: Draft) {
  let value = histories.get(draft)
  if (!value) { value = { undo: [], redo: [] }; histories.set(draft, value) }
  return value
}
function recordEdit(before: string, after: string): void {
  if (before === after) return
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let endA = before.length, endB = after.length
  while (endA > start && endB > start && before[endA - 1] === after[endB - 1]) { endA--; endB-- }
  // Repeated text can admit several equivalent edits. Prefer the one at the caret.
  const caret = Math.min(active.cursor, editor.selectionStart)
  while (start > caret && before[endA - 1] === after[endB - 1]) {
    start--
    endA--
    endB--
  }
  const h = history(active)
  h.undo.push({ start, removed: before.slice(start, endA), inserted: after.slice(start, endB), cursor: active.cursor })
  h.redo = []
  let bytes = h.undo.reduce((sum, edit) => sum + edit.removed.length + edit.inserted.length, 0)
  while (h.undo.length > 200 || (bytes > 8 * 1024 * 1024 && h.undo.length > 1)) {
    const old = h.undo.shift()!
    bytes -= old.removed.length + old.inserted.length
  }
}
function undoEdit(redo = false): void {
  if (busy || !loaded || active === emptyFolder || readMode) return
  capture()
  const h = history(active)
  const edit = (redo ? h.redo : h.undo).pop()
  if (!edit) return
  const remove = redo ? edit.removed : edit.inserted
  const insert = redo ? edit.inserted : edit.removed
  editor.value = editor.value.slice(0, edit.start) + insert + editor.value.slice(edit.start + remove.length)
  active.text = editor.value
  active.cursor = redo ? edit.start + insert.length : edit.cursor
  editor.setSelectionRange(active.cursor, active.cursor)
  centerEditorOn(edit.start)
  ;(redo ? h.undo : h.redo).push(edit)
  reportEdit()
  findController.search(false)
}
editor.addEventListener('beforeinput', (event) => {
  if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
    event.preventDefault(); undoEdit(event.inputType === 'historyRedo')
  }
})

function capture(): void {
  if (loaded && active !== emptyFolder && active === displayed) {
    recordEdit(active.text, editor.value)
    active.text = editor.value
    active.cursor = editor.selectionStart
    if (readMode) readerPositions.set(active, readerWrap.scrollTop)
    else {
      active.scrollTop = editor.scrollTop
      active.scrollLeft = editor.scrollLeft
    }
  }
}

function updateReader(): void {
  if (!active) {
    reader.innerHTML = ''
    return
  }
  const text = loaded ? editor.value : (active.text ?? '')
  const parsed = marked.parse(text, { async: false, breaks: true, gfm: true }) as string
  reader.innerHTML = parsed
}

function setReadMode(enabled: boolean): void {
  capture()
  readMode = enabled
  readModeBtn.setAttribute('aria-pressed', String(readMode))
  readModeBtn.title = readMode ? 'Exit Read Mode (Ctrl+E)' : 'Toggle Read Mode (Ctrl+E)'

  if (readMode) {
    updateReader()
    gutter.style.display = 'none'
    editorWrap.style.display = 'none'
    readerWrap.style.display = 'block'
    readerWrap.scrollTop = readerPositions.get(active) ?? 0
    readerWrap.focus()
  } else {
    readerWrap.style.display = 'none'
    gutter.style.display = ''
    editorWrap.style.display = ''
    if (!modalContainer.childElementCount) editor.focus({ preventScroll: true })
    restoreEditorPosition()
  }
}

function toggleReadMode(): void {
  if (active === emptyFolder) return
  setReadMode(!readMode)
}

function restoreEditorPosition(): void {
  editor.scrollTop = active.scrollTop ?? 0
  editor.scrollLeft = active.scrollLeft ?? 0
  findController.syncScroll()
  syntax.syncScroll()
  metrics()
}

let metricsFrame = 0
let metricsText = ''
let lineStarts = [0]

function editorLineAt(text: string, offset: number): number {
  if (text !== metricsText) {
    metricsText = text
    lineStarts = [0]
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lineStarts.push(i + 1)
  }
  let first = 0
  let last = lineStarts.length - 1
  while (first < last) {
    const middle = (first + last + 1) >> 1
    if (lineStarts[middle] <= offset) first = middle
    else last = middle - 1
  }
  return first
}

function centerEditorOn(offset: number): void {
  const text = editor.value
  const line = editorLineAt(text, offset)
  const styles = getComputedStyle(editor)
  const lineHeight = parseFloat(styles.lineHeight) || 20
  editor.scrollTop = parseFloat(styles.paddingTop) + (line + 0.5) * lineHeight - editor.clientHeight / 2
  if (editor.scrollWidth <= editor.clientWidth) return

  const start = lineStarts[line]
  const end = line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : text.length
  const measure = document.createElement('span')
  measure.className = 'editor-line-measure'
  const lineText = document.createTextNode(text.slice(start, end))
  measure.append(lineText)
  document.body.append(measure)
  // Measure the caret in the editor's font, including proportional glyphs and tabs.
  const caret = document.createRange()
  caret.setStart(lineText, offset - start)
  caret.collapse(true)
  const column = caret.getBoundingClientRect().left - measure.getBoundingClientRect().left
  measure.remove()
  editor.scrollLeft = parseFloat(styles.paddingLeft) + column - editor.clientWidth / 2
}

function metrics(): void {
  if (metricsFrame) return
  metricsFrame = requestAnimationFrame(() => {
    metricsFrame = 0
    const text = editor.value
    const cursorLine = editorLineAt(text, editor.selectionStart)
    const height = parseFloat(getComputedStyle(editor).lineHeight) || 20
    const first = Math.max(0, Math.floor(editor.scrollTop / height) - 2)
    const last = Math.min(lineStarts.length, first + Math.ceil(editor.clientHeight / height) + 5)
    const lines = document.querySelector<HTMLElement>('#lines')!
    lines.style.paddingTop = `${3 + first * height}px`
    lines.style.paddingBottom = `${3 + (lineStarts.length - last) * height}px`
    const numbers = Array.from({ length: Math.max(0, last - first) }, (_, i) => {
      const line = first + i
      if (line !== cursorLine) return document.createTextNode(String(line + 1))
      const current = document.createElement('span')
      current.className = 'line-current'
      current.textContent = String(line + 1)
      return current
    })
    lines.replaceChildren(...numbers.flatMap((number, i) => i ? ['\n', number] : [number]))
    gutter.scrollTop = editor.scrollTop
    document.querySelector('#metrics')!.textContent = `length: ${text.length}   lines: ${lineStarts.length}`
    document.querySelector('#position')!.textContent = `Ln: ${cursorLine + 1}   Col: ${editor.selectionStart - lineStarts[cursorLine] + 1}   Sel: ${editor.selectionEnd - editor.selectionStart}`
  })
}
new ResizeObserver(metrics).observe(editor)

const findController = new FindReplaceController(
  document.querySelector<HTMLElement>('#find-replace-container')!,
  editor,
  () => {
    capture()
    reportEdit()
  }
)

/* --------------------------------------------------------- file identity */

// Normalize Windows casing and separators so Explorer and the sidebar share tabs.
const windowsPaths = /Windows/i.test(navigator.userAgent)

function pathKey(path: string): string {
  return windowsPaths ? path.replace(/\\/g, '/').toLowerCase() : path
}

function samePath(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b)
}

function visibleDrafts(): Draft[] {
  const scoped = workspace?.tabs
  return scoped ? session.buffers.filter((draft) => scoped.has(draft)) : session.buffers
}

function inFolder(path: string, folder: string): boolean {
  return pathKey(path).startsWith(pathKey(folder).replace(/\/+$/, '') + '/')
}

function showFolder(path: string): void {
  if (readMode) setReadMode(false)
  capture()
  workspace = { path, tabs: new Set(), previousTab: workspace?.previousTab ?? active, request: 0 }
  active = emptyFolder
  folderSidebar.show(path)
  render()
  void persist().catch(error)
}

function closeFolder(): void {
  if (!workspace) return
  capture()
  const previous = workspace.previousTab
  workspace = undefined
  folderSidebar.hide()
  if (active === emptyFolder) active = session.buffers.includes(previous) ? previous : session.buffers.at(-1) ?? emptyFolder
  if (active === emptyFolder) add()
  else render()
  void persist().catch(error)
}

async function openSidebarFile(path: string): Promise<void> {
  const current = workspace
  if (!current || busy) return
  const request = ++current.request
  try {
    const results = await api.openPaths([path])
    if (workspace === current && current.request === request && !busy) openResults(results)
  } catch (e) {
    if (workspace === current && current.request === request) error(e)
  }
}

function findByPath(filePath: string): Draft | undefined {
  return session.buffers.find((draft) => !!draft.filePath && samePath(draft.filePath, filePath))
}

function draftFromDocument(doc: FileDocument): Draft {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    text: doc.text,
    // What is on disk right now, which is what makes the dirty check honest.
    savedText: doc.text,
    cursor: 0,
    createdAt: now,
    updatedAt: now,
    filePath: doc.path,
    eol: doc.eol,
    encoding: doc.encoding,
    bom: doc.bom
  }
}

/**
 * Whether the tab strip currently shows the active buffer as modified.
 *
 * Typing changes exactly one visible thing — the dot on one tab and the
 * asterisk in the title — and it changes it once, on the first keystroke after
 * a save. Calling `render()` for that would rebuild every tab and re-run the
 * find search on every keystroke, which is the per-keystroke work this project
 * has been bitten by before.
 */
let shownDirty: boolean | null = null

function syncDirtyMarks(dirty: boolean): void {
  if (dirty === shownDirty) return
  shownDirty = dirty

  const index = visibleDrafts().indexOf(active)
  const tab = tabs.children[index] as HTMLElement | undefined
  if (tab) tab.dataset.dirty = String(dirty)

  const mark = dirty ? '*' : ''
  const label = draftTitle(active, index)
  document.title = `${mark}${label}${TITLE_SUFFIX}`
  document.querySelector('#title')!.textContent = `${mark}${active.filePath ?? label}${TITLE_SUFFIX}`
}

function showDocumentStatus(dirty = isDirty(active)): void {
  const message = active === emptyFolder ? 'Select a file from the folder'
    : !active.filePath ? 'Unsaved draft'
    : dirty ? 'Modified — unsaved' : 'No changes'
  if (status.textContent !== message) status.textContent = message
}

function reportEdit(): void {
  active.updatedAt = Date.now()
  const dirty = isDirty(active)
  syncDirtyMarks(dirty)
  showDocumentStatus(dirty)
  metrics()
  schedule()
  syntax.update(active.filePath)
}

/** The status bar's account of the active buffer's file. */
function syncFileStatus(): void {
  document.querySelector('#eol')!.textContent = eolLabel(active?.eol ?? DEFAULT_EOL)
  document.querySelector('#encoding')!.textContent = encodingLabel(
    active?.encoding ?? 'utf8',
    active?.bom ?? false
  )
}

function render(): void {
  const visible = visibleDrafts()
  tabs.replaceChildren(
    ...visible.map((draft, i) => {
      const name = draftTitle(draft, i)
      const dirty = isDirty(draft)

      const tab = document.createElement('div')
      tab.className = 'tab'
      tab.role = 'tab'
      tab.setAttribute('aria-selected', String(draft === active))
      tab.dataset.dirty = String(dirty)
      // The full path, because a tab strip of `index.ts` tabs is otherwise a
      // guessing game about which project each one came from.
      tab.title = draft.filePath ?? 'Unsaved note'

      const icon = document.createElement('span')
      icon.className = 'tab-icon'
      icon.append(createFileIcon(draft.filePath ? fileIconForPath(draft.filePath) : defaultFileIcon))

      const title = document.createElement('span')
      title.className = 'tab-title'
      title.textContent = name

      const closeBtn = document.createElement('button')
      closeBtn.className = 'tab-close'
      closeBtn.title = 'Close'
      closeBtn.setAttribute('aria-label', `Close ${name}`)
      closeBtn.textContent = '×'

      closeBtn.onclick = (e) => {
        e.stopPropagation()
        closeDraft(draft)
      }

      tab.onclick = () => {
        if (busy) return
        capture()
        active = draft
        active.updatedAt = Date.now()
        render()
        void persist().catch(error)
        if (!readMode) editor.focus({ preventScroll: true })
      }

      tab.append(icon, title, closeBtn)
      return tab
    })
  )

  const switched = displayed !== active
  const textChanged = editor.value !== active.text
  displayed = active
  editor.disabled = active === emptyFolder
  gutter.hidden = editor.disabled
  for (const id of ['read-mode-btn', 'save', 'save-as', 'find-btn', 'undo', 'redo']) {
    document.querySelector<HTMLButtonElement>('#' + id)!.disabled = editor.disabled
  }
  if (editor.disabled) findController.close()
  if (textChanged) editor.value = active.text
  if (switched || textChanged) {
    editor.setSelectionRange(active.cursor, active.cursor)
    if (!readMode) restoreEditorPosition()
  }

  shownDirty = isDirty(active)
  const mark = shownDirty ? '*' : ''
  const label = active === emptyFolder && workspace
    ? baseName(workspace.path.replace(/[\\/]+$/, '')) || workspace.path
    : draftTitle(active, visible.indexOf(active))
  document.title = `${mark}${label}${TITLE_SUFFIX}`
  // The title bar gets the whole path when there is one; the tab already
  // carries the short name, so repeating it there would say nothing new.
  document.querySelector('#title')!.textContent = `${mark}${active.filePath ?? label}${TITLE_SUFFIX}`
  showDocumentStatus(shownDirty)
  syncFileStatus()
  folderSidebar.select(active.filePath ?? null)
  metrics()
  findController.search(false)
  syntax.update(active.filePath)
  if (readMode) {
    updateReader()
    if (switched) readerWrap.scrollTop = readerPositions.get(active) ?? 0
  }
}

function add(): void {
  active = {
    id: crypto.randomUUID(),
    text: '',
    cursor: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    filePath: null,
    savedText: null,
    eol: DEFAULT_EOL,
    encoding: 'utf8',
    bom: false
  }
  session.buffers.push(active)
  workspace?.tabs.add(active)
  render()
}

/* -------------------------------------------------------------- opening */

/**
 * Turn files read by the main process into tabs.
 *
 * Every arrival path ends up here — the command line, a second instance, the
 * Open dialog, and a drop on the window — so the three rules that make this
 * feel like an editor are stated once: a file already open is focused rather
 * than duplicated, a single untouched "new 1" is consumed rather than left
 * beside the file the user actually asked for, and a file that could not be
 * read says so instead of opening an empty tab.
 */
function openResults(results: FileOpenResult[], restrictToFolder = false): void {
  if (!results.length) return
  capture()
  if (workspace && !restrictToFolder) {
    const folder = workspace.path
    if (results.some((result) => result.ok && !inFolder(result.doc.path, folder))) {
      workspace = undefined
      folderSidebar.hide()
    }
  }

  const failures: string[] = []
  let opened = 0

  for (const result of results) {
    if (workspace && !inFolder(result.ok ? result.doc.path : result.path, workspace.path)) continue
    if (!result.ok) {
      failures.push(`${baseName(result.path)} — ${result.error}`)
      continue
    }

    const existing = findByPath(result.doc.path)
    if (existing) {
      // Its contents are deliberately left alone. Re-opening a file with
      // unsaved edits in it must not be a way to lose them.
      if (!isDirty(existing)) {
        if (existing.text !== result.doc.text) histories.delete(existing)
        Object.assign(existing, { text: result.doc.text, savedText: result.doc.text, eol: result.doc.eol, encoding: result.doc.encoding, bom: result.doc.bom })
        existing.cursor = Math.min(existing.cursor, existing.text.length)
      } else if (existing.savedText !== result.doc.text) {
        failures.push(`${baseName(result.doc.path)} changed on disk. Your edits are kept; use Save As to save a copy.`)
      }
      active = existing
      active.updatedAt = Date.now()
      workspace?.tabs.add(active)
      opened++
      continue
    }

    const visible = visibleDrafts()
    const only = visible.length === 1 ? visible[0] : null
    if (only && !only.filePath && only.text === '') {
      session.buffers = session.buffers.filter((draft) => draft !== only)
      workspace?.tabs.delete(only)
    }

    active = draftFromDocument(result.doc)
    session.buffers.push(active)
    workspace?.tabs.add(active)
    opened++
  }

  // Every failure at once would leave nothing to show, and the tab strip is
  // never allowed to be empty.
  if (!session.buffers.length && !workspace) add()
  else render()

  void persist().catch(error)
  if (!readMode && !modalContainer.childElementCount) editor.focus({ preventScroll: true })

  if (failures.length) status.textContent = failures.join('   •   ')
  else if (opened && active.filePath && !isDirty(active)) status.textContent = `Opened ${active.filePath}`
}

async function openFromDialog(): Promise<void> {
  if (!loaded || busy) return
  capture()
  status.textContent = 'Choose a file…'
  try {
    const results = await api.openDialog()
    if (!results.length) {
      status.textContent = 'Open cancelled'
      return
    }
    openResults(results)
  } catch (e) {
    error(e)
  }
}

/* --------------------------------------------------------------- saving */

function error(e: unknown): void {
  status.textContent = String(e)
}

const persistedDrafts = new Map<string, Draft>()
function persist(): Promise<void> {
  clearTimeout(timer)
  if (!loaded) return Promise.reject(new Error('Draft cache could not be restored.'))
  capture()
  const snapshot: Session = { version: 1, buffers: session.buffers.map((draft) => ({ ...draft })) }
  writes = writes.catch(() => {}).then(async () => {
    const order = snapshot.buffers.map((draft) => draft.id)
    const changed = snapshot.buffers.filter((draft) => {
      const previous = persistedDrafts.get(draft.id)
      return !previous || Object.keys(draft).some((key) => draft[key as keyof Draft] !== previous[key as keyof Draft])
    })
    if (api.persistChanges) await api.persistChanges(changed, order)
    else await api.persist(snapshot)
    for (const draft of changed) persistedDrafts.set(draft.id, draft)
    for (const id of persistedDrafts.keys()) if (!order.includes(id)) persistedDrafts.delete(id)
  })
  return writes
}

function schedule(): void {
  clearTimeout(timer)
  timer = setTimeout(() => {
    void persist().catch(error)
  }, 2500)
}

function newDraft(): void {
  if (!loaded || busy) return
  if (readMode) setReadMode(false)
  capture()
  add()
  void persist().catch(error)
  editor.focus()
}

/**
 * Run one write, whichever kind it is.
 *
 * The editor is frozen for the duration — a keystroke landing between the
 * snapshot going to the main process and the result coming back would be
 * marked saved without ever having been written. Unlike the draft-only version
 * this replaces, a saved buffer *stays open*: that is the difference between a
 * scratchpad that files things away and an editor.
 */
async function runSave(call: () => Promise<FileSaveResult>, target: Draft): Promise<void> {
  busy = true
  editor.readOnly = true
  saving = (async () => {
    try {
      await persist()
      const written = target.text
      status.textContent = target.filePath ? 'Saving…' : 'Choose where to save…'

      const result = await call()
      if (result.cancelled) {
        status.textContent = 'Save cancelled — nothing written'
        return
      }
      if (!result.ok || !result.path) {
        status.textContent = result.error ?? 'Could not save that file.'
        return
      }

      target.filePath = result.path
      target.savedText = written
      target.updatedAt = Date.now()
      if (workspace && !inFolder(result.path, workspace.path)) {
        workspace = undefined
        folderSidebar.hide()
      }
      render()
      await persist()
      status.textContent = `Saved ${result.path}`
    } catch (e) {
      error(e)
    } finally {
      busy = false
      editor.readOnly = false
    }
  })()
  await saving
  saving = undefined
}

/** Ctrl+S: straight to disk once the buffer has a file; otherwise Save As. */
async function save(): Promise<void> {
  if (!loaded || busy || active === emptyFolder) return
  capture()
  const target = active
  if (!target.filePath) {
    await runSave(() => api.saveAs(structuredClone(target)), target)
    return
  }
  if (!isDirty(target)) {
    showDocumentStatus(false)
    return
  }
  await runSave(() => api.saveFile(structuredClone(target)), target)
}

/** Ctrl+Shift+S: always ask, for a copy or a rename. */
async function saveAs(): Promise<void> {
  if (!loaded || busy || active === emptyFolder) return
  capture()
  const target = active
  await runSave(() => api.saveAs(structuredClone(target)), target)
}

/* -------------------------------------------------------------- closing */

function closeDraft(draftToClose: Draft): void {
  if (busy || !loaded || draftToClose === emptyFolder) return
  capture()

  if (isDirty(draftToClose)) {
    showCloseWarning(draftToClose)
    return
  }

  executeCloseDraft(draftToClose)
}

function executeCloseDraft(draftToClose: Draft): void {
  const wasActive = draftToClose === active
  const oldIndex = visibleDrafts().indexOf(draftToClose)
  session.buffers = session.buffers.filter((d) => d !== draftToClose)
  workspace?.tabs.delete(draftToClose)
  const remaining = visibleDrafts()

  if (remaining.length === 0 && !workspace) {
    add()
  } else {
    if (wasActive) {
      if (!remaining.length && readMode) setReadMode(false)
      active = remaining[Math.min(oldIndex, remaining.length - 1)] ?? emptyFolder
    }
    render()
  }
  void persist().catch(error)
  if (!readMode) editor.focus({ preventScroll: true })
}

function showCloseWarning(draftToClose: Draft): void {
  const existing = document.querySelector('#close-warning-modal')
  if (existing) existing.remove()

  const modal = document.createElement('div')
  modal.className = 'modal-backdrop'
  modal.id = 'close-warning-modal'

  const name = draftTitle(draftToClose, session.buffers.indexOf(draftToClose))
  const backed = !!draftToClose.filePath
  const detail = backed
    ? `“${draftToClose.filePath}” has unsaved changes. If you close it now, those changes are lost.`
    : `This note has unsaved content (${draftToClose.text.length} characters). If you close it, your changes will be discarded.`

  modal.innerHTML = `
    <div class="modal-dialog confirm-dialog" style="max-width: 460px;">
      <div class="modal-header">
        <h3></h3>
        <button class="modal-close-btn" id="confirm-x" title="Cancel (Esc)">×</button>
      </div>
      <div class="modal-body">
        <p style="margin: 0; line-height: 1.5; font-size: 13px;"></p>
      </div>
      <div class="modal-footer" style="justify-content: flex-end; gap: 8px;">
        <button id="confirm-cancel" class="secondary-btn">Keep Open</button>
        <button id="confirm-save" class="primary-btn">${backed ? 'Save' : 'Save As…'}</button>
        <button id="confirm-discard" class="danger-btn">Discard Changes</button>
      </div>
    </div>
  `
  // Set as text, never as markup: a file path is user data and can carry
  // anything, including something that would otherwise be parsed as HTML.
  modal.querySelector('h3')!.textContent = `Close "${name}"?`
  modal.querySelector('.modal-body p')!.textContent = detail

  const close = (): void => {
    modal.remove()
    editor.focus()
  }

  modal.querySelector('#confirm-x')!.addEventListener('click', close)
  modal.querySelector('#confirm-cancel')!.addEventListener('click', close)
  modal.addEventListener('click', (e: MouseEvent) => { if (e.target === modal) close() })

  modal.querySelector('#confirm-discard')!.addEventListener('click', () => {
    modal.remove()
    executeCloseDraft(draftToClose)
  })

  modal.querySelector('#confirm-save')!.addEventListener('click', async () => {
    modal.remove()
    active = draftToClose
    render()
    await save()
    // A cancelled Save As, or a write that failed, leaves the buffer dirty —
    // and therefore open. Closing it anyway would be the data loss the dialog
    // exists to prevent.
    if (!isDirty(draftToClose)) executeCloseDraft(draftToClose)
  })

  modalContainer.replaceChildren(modal)
}

function cycleTab(delta: number): void {
  const visible = visibleDrafts()
  if (busy || visible.length <= 1) return
  capture()
  const idx = visible.indexOf(active)
  const nextIdx = (idx + delta + visible.length) % visible.length
  active = visible[nextIdx]
  active.updatedAt = Date.now()
  render()
  void persist().catch(error)
  if (!readMode) editor.focus({ preventScroll: true })
}

function duplicateCurrentLine(): void {
  if (busy || !loaded || active === emptyFolder || readMode) return
  const text = editor.value
  const selStart = editor.selectionStart
  const selEnd = editor.selectionEnd

  const lineStart = text.lastIndexOf('\n', selStart - 1) + 1
  let lineEnd = text.indexOf('\n', selEnd)
  if (lineEnd === -1) lineEnd = text.length

  const lineText = text.slice(lineStart, lineEnd)
  const toInsert = '\n' + lineText
  const colOffset = selStart - lineStart

  editor.focus()
  editor.setSelectionRange(lineEnd, lineEnd)

  const ok = document.execCommand('insertText', false, toInsert)
  if (!ok) {
    editor.value = text.slice(0, lineEnd) + toInsert + text.slice(lineEnd)
  }

  const newCursor = lineEnd + 1 + colOffset
  editor.setSelectionRange(newCursor, newCursor)

  capture()
  reportEdit()
  findController.search(false)
}

// Toolbar button listeners
document.querySelector<HTMLButtonElement>('#new')!.onclick = newDraft
document.querySelector<HTMLButtonElement>('#open')!.onclick = () => { void openFromDialog() }
openFolderButton.onclick = async () => {
  if (!loaded || busy) return
  try {
    const folder = await api.chooseFolder()
    await saving
    if (folder) showFolder(folder)
  } catch (e) {
    error(e)
  }
}
document.querySelector<HTMLButtonElement>('#save')!.onclick = () => { void save() }
document.querySelector<HTMLButtonElement>('#save-as')!.onclick = () => { void saveAs() }
document.querySelector<HTMLButtonElement>('#undo')!.onclick = () => {
  editor.focus()
  undoEdit()
}
document.querySelector<HTMLButtonElement>('#redo')!.onclick = () => {
  editor.focus()
  undoEdit(true)
}
document.querySelector<HTMLButtonElement>('#find-btn')!.onclick = () => {
  findController.toggle(false)
}
let settingsView: ReturnType<typeof buildSettingsModal> | undefined

function showSettings(page: SettingsPage = 'theme'): void {
  if (!settingsView) {
    settingsView = buildSettingsModal(page, () => {
      settingsView = undefined
      settingsButton.focus()
    }, (message) => { status.textContent = message })
    modalContainer.replaceChildren(settingsView.modal)
  }
  settingsView.select(page)
}

settingsButton.onclick = () => showSettings()
document.querySelector<HTMLButtonElement>('#window-minimize')!.onclick = () => api.minimize()
document.querySelector<HTMLButtonElement>('#window-close')!.onclick = () => api.close()
const maximizeButton = document.querySelector<HTMLButtonElement>('#window-maximize')!
maximizeButton.onclick = () => api.toggleMaximize()
api.onWindowMaximized((maximized) => {
  maximizeButton.dataset.maximized = String(maximized)
  const label = maximized ? 'Restore' : 'Maximize'
  maximizeButton.title = label
  maximizeButton.setAttribute('aria-label', label)
})
readModeBtn.onclick = toggleReadMode

reader.addEventListener('click', (e: MouseEvent) => {
  const target = (e.target as HTMLElement).closest('a')
  if (!target) return
  const href = target.getAttribute('href')
  if (href && /^https?:\/\//i.test(href)) {
    e.preventDefault()
    window.open(href, '_blank')
  }
})

tabs.title = 'Double-click empty space to create a new note'

tabs.addEventListener('dblclick', (e: MouseEvent) => {
  const target = e.target as HTMLElement
  if (target.closest('.tab-close')) return

  const tabEl = target.closest('.tab')
  if (!tabEl) {
    if (busy) return
    capture()
    add()
    editor.focus()
    void persist().catch(error)
    return
  }

  const tabIndex = Array.from(tabs.querySelectorAll('.tab')).indexOf(tabEl)
  const draft = visibleDrafts()[tabIndex]
  if (draft) {
    if (!draft.filePath && draft.text.trim().length === 0) {
      if (busy) return
      capture()
      add()
      editor.focus()
      void persist().catch(error)
    }
  }
})

/**
 * Files dropped on the window.
 *
 * A sandboxed renderer cannot read a `File`'s path any more, so the preload
 * hands it over via `webUtils`. Both listeners are needed: without the
 * `dragover` preventDefault the drop never fires, and Chromium would navigate
 * the window to the file instead — which the `will-navigate` guard in the main
 * process would then block, leaving nothing happening at all.
 */
document.addEventListener('dragover', (event: DragEvent) => {
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
})

document.addEventListener('drop', (event: DragEvent) => {
  event.preventDefault()
  if (busy || !loaded) return
  const dropped = Array.from(event.dataTransfer?.files ?? [])
  if (!dropped.length) return
  const paths = dropped.map((file) => api.pathForFile(file)).filter((p) => !!p)
  if (paths.length) void api.openPaths(paths).then(openResults, error)
})

api.onNew?.(() => {
  if (busy) return
  capture()
  add()
  editor.focus()
  void persist().catch(error)
})

function openLaunchTargets({ files, folder }: LaunchTargets): void {
  if (folder) showFolder(folder)
  if (files.length) openResults(files, !!folder)
}

function drainLaunches(): void {
  launchQueue = launchQueue.then(async () => {
    const targets = await api.takePendingLaunches()
    await saving
    openLaunchTargets(targets)
  }).catch(error)
}

api.onLaunchQueued(() => {
  if (loaded) drainLaunches()
})

// Editor input listeners
editor.oninput = () => {
  capture()
  reportEdit()
  findController.search(false)
}
editor.onselect = () => {
  capture()
  metrics()
  findController.syncScroll()
}
editor.onkeyup = () => {
  metrics()
  findController.syncScroll()
}
editor.onclick = () => {
  metrics()
  findController.syncScroll()
}
editor.onscroll = () => {
  metrics()
  document.querySelector('#gutter')!.scrollTop = editor.scrollTop
  findController.syncScroll()
  syntax.syncScroll()
}
document.addEventListener('notula-theme-change', () => {
  syntax.update(active.filePath)
  metrics()
})

api.onFlush(async (token) => {
  const slow = setTimeout(() => { status.textContent = 'Saving session…' }, 300)
  try {
    await saving
    editor.readOnly = true
    await persist()
    api.flushed(token)
  } catch (e) {
    error(e)
    api.flushed(token, String(e))
  } finally {
    clearTimeout(slow)
    editor.readOnly = false
  }
})

window.onblur = () => {
  if (loaded) void persist().catch(error)
}

// Global keydown with customizable shortcuts
document.onkeydown = (event) => {
  const shortcuts = getShortcuts()
  // If a modal is open, let Esc close it
  const openModal = document.querySelector<HTMLElement>('.modal-backdrop')
  if (openModal) {
    if (event.key === 'Escape') {
      if (openModal.oncancel) openModal.dispatchEvent(new Event('cancel'))
      else openModal.remove()
      event.preventDefault()
    } else if (openModal.id === 'settings-modal') {
      if (matchesShortcut(event, shortcuts.openTheme)) {
        event.preventDefault()
        showSettings('theme')
      } else if (matchesShortcut(event, shortcuts.openShortcuts)) {
        event.preventDefault()
        showSettings('shortcuts')
      }
    }
    return
  }

  if (matchesShortcut(event, shortcuts.newDraft)) {
    event.preventDefault()
    newDraft()
    return
  }
  if (matchesShortcut(event, shortcuts.open)) {
    event.preventDefault()
    void openFromDialog()
    return
  }
  if (matchesShortcut(event, shortcuts.saveAs)) {
    event.preventDefault()
    void saveAs()
    return
  }
  if (matchesShortcut(event, shortcuts.save)) {
    event.preventDefault()
    void save()
    return
  }
  if (matchesShortcut(event, shortcuts.find)) {
    event.preventDefault()
    if (active !== emptyFolder) findController.toggle(false)
    return
  }
  if (matchesShortcut(event, shortcuts.replace)) {
    event.preventDefault()
    if (active !== emptyFolder) findController.toggle(true)
    return
  }
  if (matchesShortcut(event, shortcuts.closeTab)) {
    event.preventDefault()
    closeDraft(active)
    return
  }
  if (matchesShortcut(event, shortcuts.closeWindow)) {
    event.preventDefault()
    api.close()
    return
  }
  if (matchesShortcut(event, shortcuts.undo)) {
    const activeEl = document.activeElement
    if (activeEl && (activeEl.id === 'find-query' || activeEl.id === 'replace-text')) {
      return
    }
    event.preventDefault()
    editor.focus()
    undoEdit()
    return
  }
  if (matchesShortcut(event, shortcuts.redo)) {
    const activeEl = document.activeElement
    if (activeEl && (activeEl.id === 'find-query' || activeEl.id === 'replace-text')) {
      return
    }
    event.preventDefault()
    editor.focus()
    undoEdit(true)
    return
  }
  if (matchesShortcut(event, shortcuts.duplicateLine)) {
    event.preventDefault()
    duplicateCurrentLine()
    return
  }
  if (matchesShortcut(event, shortcuts.nextTab)) {
    event.preventDefault()
    cycleTab(1)
    return
  }
  if (matchesShortcut(event, shortcuts.prevTab)) {
    event.preventDefault()
    cycleTab(-1)
    return
  }
  if (matchesShortcut(event, shortcuts.openTheme)) {
    event.preventDefault()
    showSettings('theme')
    return
  }
  if (matchesShortcut(event, shortcuts.openShortcuts)) {
    event.preventDefault()
    showSettings('shortcuts')
    return
  }
  if (matchesShortcut(event, shortcuts.toggleReadMode)) {
    event.preventDefault()
    toggleReadMode()
    return
  }
}

// A folder launch keeps cached drafts available until the user opens them or exits the folder.
void api.load().then(async (restored) => {
  session = restored
  for (const draft of session.buffers) persistedDrafts.set(draft.id, { ...draft })
  const targets = await api.takePendingLaunches()
  const files = targets.folder ? [] : session.buffers.filter((draft) => draft.filePath)
  const refreshed = await api.openPaths(files.map((draft) => draft.filePath!))
  const warnings: string[] = []
  for (let i = 0; i < files.length; i++) {
    const draft = files[i], result = refreshed[i]
    if (result?.ok && !isDirty(draft)) {
      Object.assign(draft, { text: result.doc.text, savedText: result.doc.text, eol: result.doc.eol, encoding: result.doc.encoding, bom: result.doc.bom })
      draft.cursor = Math.min(draft.cursor, draft.text.length)
    } else if (!result?.ok || draft.savedText !== result.doc.text) {
      warnings.push(`${baseName(draft.filePath!)} changed or is missing. Cached edits are kept; use Save As for a recovery copy.`)
    }
  }
  session.buffers.sort((a, b) => a.updatedAt - b.updatedAt)
  loaded = true
  openFolderButton.disabled = false
  active = session.buffers.at(-1) ?? emptyFolder
  if (!targets.folder) {
    if (active === emptyFolder) add()
    else render()
    if (!modalContainer.childElementCount) editor.focus({ preventScroll: true })
    if (warnings.length) status.textContent = warnings.join(' ')
  }

  openLaunchTargets(targets)
  drainLaunches()
}).catch(error)

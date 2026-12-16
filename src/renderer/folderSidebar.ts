import type { QuickApi } from '../shared/quicknoteSession'
import { baseName } from '../shared/textFiles'
import { closedFolderIcon, createFileIcon, fileIconForPath, openFolderIcon } from './fileIcons'

export function createFolderSidebar(
  listFolder: QuickApi['listFolder'],
  pathKey: (path: string) => string,
  openFile: (path: string) => void,
  closeFolder: () => void
) {
  const sidebar = document.querySelector<HTMLElement>('#folder-sidebar')!
  const heading = document.querySelector<HTMLElement>('#folder-name')!
  const entries = document.querySelector<HTMLElement>('#folder-entries')!
  const closeButton = document.querySelector<HTMLButtonElement>('#close-folder')!
  const files = new Map<string, HTMLButtonElement>()
  let activePath: string | null = null
  let current: HTMLButtonElement | undefined

  function select(path: string | null): void {
    activePath = path
    current?.removeAttribute('aria-current')
    current = path ? files.get(pathKey(path)) : undefined
    current?.setAttribute('aria-current', 'true')
  }

  function message(container: HTMLElement, text: string): void {
    const label = document.createElement('div')
    label.className = 'folder-message'
    label.setAttribute('role', 'status')
    label.textContent = text
    container.replaceChildren(label)
  }

  function entryLabel(name: string, ...icons: HTMLImageElement[]): HTMLSpanElement {
    const label = document.createElement('span')
    label.className = 'folder-entry-label'
    const title = document.createElement('span')
    title.className = 'folder-entry-name'
    title.textContent = name
    label.append(...icons, title)
    return label
  }

  async function fill(container: HTMLElement, path: string): Promise<boolean> {
    message(container, 'Loading…')
    try {
      const children = await listFolder(path)
      if (!container.isConnected) return false
      if (!children.length) {
        message(container, 'Empty folder')
        return true
      }
      const rows = document.createDocumentFragment()
      for (const entry of children) {
        if (entry.directory) {
          const folder = document.createElement('details')
          const summary = document.createElement('summary')
          const closed = createFileIcon(closedFolderIcon)
          closed.classList.add('folder-icon-closed')
          const opened = createFileIcon(openFolderIcon)
          opened.classList.add('folder-icon-open')
          summary.append(entryLabel(entry.name, closed, opened))
          summary.title = entry.path
          const nested = document.createElement('div')
          nested.className = 'folder-nested'
          folder.append(summary, nested)
          let loading = false
          folder.ontoggle = async () => {
            if (!folder.open || loading) return
            loading = true
            if (await fill(nested, entry.path)) folder.ontoggle = null
            loading = false
          }
          rows.append(folder)
        } else {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'folder-file'
          button.append(entryLabel(entry.name, createFileIcon(fileIconForPath(entry.path))))
          button.title = entry.path
          button.onclick = () => openFile(entry.path)
          files.set(pathKey(entry.path), button)
          rows.append(button)
        }
      }
      container.replaceChildren(rows)
      select(activePath)
      return true
    } catch {
      if (container.isConnected) message(container, 'Could not read this folder')
      return false
    }
  }

  function clear(): void {
    entries.replaceChildren()
    files.clear()
    current = undefined
  }

  function hide(): void {
    clear()
    sidebar.hidden = true
  }

  closeButton.onclick = closeFolder

  return {
    show(path: string): void {
      clear()
      heading.textContent = baseName(path.replace(/[\\/]+$/, '')) || path
      heading.title = path
      sidebar.hidden = false
      const root = document.createElement('div')
      entries.append(root)
      entries.scrollTop = 0
      void fill(root, path)
    },
    select,
    hide
  }
}

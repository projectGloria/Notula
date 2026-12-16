import type { QuickApi } from '../shared/quicknoteSession'
import { baseName } from '../shared/textFiles'

export function createFolderSidebar(
  listFolder: QuickApi['listFolder'],
  pathKey: (path: string) => string,
  openFile: (path: string) => void
) {
  const sidebar = document.querySelector<HTMLElement>('#folder-sidebar')!
  const heading = document.querySelector<HTMLElement>('#folder-name')!
  const entries = document.querySelector<HTMLElement>('#folder-entries')!
  const openButton = document.querySelector<HTMLButtonElement>('#open-folder')!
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
          summary.textContent = entry.name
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
          button.textContent = entry.name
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

  closeButton.onclick = () => {
    clear()
    sidebar.hidden = true
    openButton.focus()
  }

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
    select
  }
}

import { baseName } from '../shared/textFiles'
import mappings from './fileIconMappings.json'

export const { fallback: defaultFileIcon, folder: closedFolderIcon, folderOpen: openFolderIcon } = mappings
const files = new Map(Object.entries(mappings.files))
const extensions = new Map(Object.entries(mappings.extensions))

export function fileIconForPath(path: string): string {
  const name = baseName(path).toLowerCase()
  const exact = files.get(name)
  if (exact) return exact

  for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
    const icon = extensions.get(name.slice(dot + 1))
    if (icon) return icon
  }
  return extensions.get(name) ?? defaultFileIcon
}

export function createFileIcon(icon: string): HTMLImageElement {
  const image = document.createElement('img')
  image.className = icon === defaultFileIcon ? 'file-icon file-icon-default' : 'file-icon'
  image.src = new URL(`file-icons/${icon}`, document.baseURI).href
  image.alt = ''
  image.draggable = false
  return image
}

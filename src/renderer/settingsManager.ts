import { buildThemeSettings, getThemeConfig, setThemeConfig, DEFAULT_THEME_CONFIG } from './themeManager'
import { buildShortcutSettings, getShortcuts, setShortcuts } from './shortcutManager'
import { serializeSettingsPayload, parseSettingsPayload, type FullQuickNoteSettings } from '../shared/quicknoteSettings'
import { APP_NAME } from '../shared/appNames'

export { type FullQuickNoteSettings }
export type SettingsPage = typeof settingsTabs[number]['id']

export function exportSettingsData(): string {
  return serializeSettingsPayload(getThemeConfig(), getShortcuts())
}

export function importSettingsData(jsonStr: string): { success: boolean; message: string } {
  const result = parseSettingsPayload(jsonStr)
  if (!result.success || !result.data) {
    return { success: false, message: result.message }
  }

  setThemeConfig(result.data.theme)
  setShortcuts(result.data.shortcuts)
  return { success: true, message: 'Settings imported and applied successfully!' }
}

export async function triggerExport(): Promise<boolean> {
  const content = exportSettingsData()
  if (window.quicknote?.exportSettings) return window.quicknote.exportSettings(content)

  // Fallback to browser blob download
  try {
    const blob = new Blob([content], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'notula-settings.json'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    return true
  } catch {
    return false
  }
}

export async function triggerImport(): Promise<{ success: boolean; message: string }> {
  if (window.quicknote?.importSettings) {
    const content = await window.quicknote.importSettings()
    if (!content) return { success: false, message: 'Import cancelled' }
    return importSettingsData(content)
  }

  // Fallback to file input
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) {
        resolve({ success: false, message: 'No file selected' })
        return
      }
      const reader = new FileReader()
      reader.onload = () => {
        resolve(importSettingsData(String(reader.result || '')))
      }
      reader.onerror = () => {
        resolve({ success: false, message: 'Error reading file' })
      }
      reader.readAsText(file)
    }
    input.click()
  })
}

const settingsTabs = [
  { id: 'theme', label: 'Theme' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'export', label: 'Export' },
  { id: 'import', label: 'Import' },
  { id: 'desktop', label: 'Desktop Shortcut' },
  { id: 'reset', label: 'Reset' }
] as const

const actions = {
  export: {
    description: 'Save your theme, typography, and keyboard shortcuts to a JSON file.',
    label: 'Export Settings…',
    button: 'primary-btn'
  },
  import: {
    description: 'Restore your theme, typography, and keyboard shortcuts from a Notula settings file.',
    label: 'Import Settings…',
    button: 'primary-btn'
  },
  desktop: {
    description: `Create a ${APP_NAME} shortcut on your Windows desktop.`,
    label: 'Create Desktop Shortcut',
    button: 'secondary-btn'
  },
  reset: {
    description: 'Restore the default theme, typography, and keyboard shortcuts.',
    label: 'Reset to Factory Defaults',
    button: 'danger-btn'
  }
} as const

export function buildSettingsModal(initialPage: SettingsPage, onClose: () => void, onStatus: (message: string) => void) {
  const modal = document.createElement('div')
  modal.className = 'modal-backdrop'
  modal.id = 'settings-modal'
  modal.innerHTML = `
    <div class="modal-dialog settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-heading">
      <div class="modal-header">
        <h3 id="settings-heading">Settings</h3>
        <button type="button" class="modal-close-btn" id="settings-modal-close" aria-label="Close Settings" title="Close (Esc)">×</button>
      </div>
      <div class="settings-tabs" role="tablist" aria-label="Settings sections">
        ${settingsTabs.map(({ id, label }) => `
          <button type="button" role="tab" id="settings-tab-${id}" aria-controls="settings-panel-${id}">${label}</button>
        `).join('')}
      </div>
      ${settingsTabs.map(({ id }) => `
        <section class="settings-panel" role="tabpanel" id="settings-panel-${id}" aria-labelledby="settings-tab-${id}" hidden></section>
      `).join('')}
      <div class="settings-notice" role="status"></div>
    </div>
  `

  const tabs = Array.from(modal.querySelectorAll<HTMLButtonElement>('[role=tab]'))
  const notice = modal.querySelector<HTMLElement>('.settings-notice')!
  const panel = (id: SettingsPage): HTMLElement => modal.querySelector(`#settings-panel-${id}`)!
  let selected: SettingsPage | undefined

  function report(page: SettingsPage, message: string): void {
    onStatus(message)
    if (selected === page && modal.isConnected) notice.textContent = message
  }

  const theme = buildThemeSettings(panel('theme'), (message) => report('theme', message))
  const shortcuts = buildShortcutSettings(panel('shortcuts'), (message) => report('shortcuts', message))

  function select(page: SettingsPage, focus = true): void {
    if (selected !== page) {
      if (selected === 'theme') theme.endPreview()
      if (selected === 'shortcuts') shortcuts.stopRecording()
      selected = page
      for (const [index, tab] of settingsTabs.entries()) {
        const active = tab.id === page
        tabs[index].setAttribute('aria-selected', String(active))
        tabs[index].tabIndex = active ? 0 : -1
        panel(tab.id).hidden = !active
      }
      notice.textContent = ''
      if (page === 'theme') theme.preview()
    }
    if (focus) modal.querySelector<HTMLButtonElement>(`#settings-tab-${page}`)!.focus()
  }

  function close(): void {
    if (selected === 'theme') theme.endPreview()
    modal.remove()
    onClose()
  }
  modal.querySelector('#settings-modal-close')!.addEventListener('click', close)
  modal.oncancel = close
  modal.onclick = (event) => { if (event.target === modal) close() }

  tabs.forEach((tab, index) => {
    tab.onclick = () => select(settingsTabs[index].id)
    tab.onkeydown = (event) => {
      let next: number
      switch (event.key) {
        case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break
        case 'ArrowRight': next = (index + 1) % tabs.length; break
        case 'Home': next = 0; break
        case 'End': next = tabs.length - 1; break
        default: return
      }
      event.preventDefault()
      select(settingsTabs[next].id)
    }
  })

  modal.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return
    const controls = Array.from(modal.querySelectorAll<HTMLElement>('button, input, select'))
      .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0)
    const first = controls[0]
    const last = controls.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  })

  const utilities = {
    export: async () => await triggerExport() ? 'Settings exported.' : 'Export cancelled.',
    import: async () => {
      const result = await triggerImport()
      if (result.success) {
        theme.reset()
        shortcuts.reset()
      }
      return result.message
    },
    desktop: async () => {
      const result = await window.quicknote?.createDesktopShortcut?.()
      return result?.ok ? 'Desktop shortcut created.' : result?.error ?? 'Could not create the desktop shortcut.'
    },
    reset: () => {
      if (!window.confirm('Reset the theme, fonts, and keyboard shortcuts to their defaults?')) return
      setThemeConfig(DEFAULT_THEME_CONFIG)
      setShortcuts({})
      theme.reset()
      shortcuts.reset()
      return 'Factory defaults restored.'
    }
  }
  for (const page of Object.keys(actions) as (keyof typeof actions)[]) {
    const { description, label, button } = actions[page]
    const view = panel(page)
    view.innerHTML = `
      <div class="modal-body settings-action">
        <p>${description}</p>
        <button type="button" class="${button}">${label}</button>
      </div>
    `
    const control = view.querySelector<HTMLButtonElement>('button')!
    control.onclick = async () => {
      control.disabled = true
      try {
        const message = await utilities[page]()
        if (message) report(page, message)
      } catch (error) {
        report(page, error instanceof Error ? error.message : String(error))
      } finally {
        control.disabled = false
        if (selected === page && modal.isConnected && document.activeElement === document.body) control.focus()
      }
    }
  }

  select(initialPage, false)
  return { modal, select }
}

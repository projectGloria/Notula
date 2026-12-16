import {
  type ShortcutDefinition,
  DEFAULT_SHORTCUTS,
  formatKeyCombination,
  matchesShortcut
} from '../shared/quicknoteShortcuts'

export {
  type ShortcutDefinition,
  DEFAULT_SHORTCUTS,
  formatKeyCombination,
  matchesShortcut
}

const STORAGE_KEY = 'notula-shortcuts'

let currentShortcuts: Record<string, string> = {}

export function getShortcuts(): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [id, def] of Object.entries(DEFAULT_SHORTCUTS)) {
    result[id] = currentShortcuts[id] || def.defaultKey
  }
  return result
}

export function setShortcuts(newMap: Record<string, string>): void {
  currentShortcuts = { ...newMap }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentShortcuts))
    }
  } catch {}
}

export function initShortcuts(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        currentShortcuts = JSON.parse(raw)
      }
    }
  } catch {}
}

export function formatEventAsShortcut(e: KeyboardEvent): string | null {
  return formatKeyCombination(e)
}

export function buildShortcutSettings(panel: HTMLElement, report: (message: string) => void) {
  let draftShortcuts = getShortcuts()
  let recordingActionId: string | null = null
  let conflictMessage = ''

  const renderContent = (focus?: string): void => {
    const scrollTop = panel.querySelector('.modal-body')?.scrollTop ?? 0
    panel.innerHTML = `
        <div class="modal-body shortcut-editor-body">
          <p class="shortcut-tip">Click any key combination to record a new shortcut. Press Escape to cancel recording.</p>
          ${conflictMessage ? '<div class="shortcut-conflict-banner" role="status"></div>' : ''}
          <div class="shortcut-table">
            <div class="shortcut-header-row">
              <span class="col-name">Action</span>
              <span class="col-desc">Description</span>
              <span class="col-key">Shortcut</span>
              <span class="col-act">Reset</span>
            </div>
            ${Object.entries(DEFAULT_SHORTCUTS).map(([id, def]) => {
              const isRecording = recordingActionId === id
              return `
                <div class="shortcut-row ${isRecording ? 'recording' : ''}" data-action-id="${id}">
                  <span class="col-name"><strong>${def.name}</strong></span>
                  <span class="col-desc">${def.description}</span>
                  <span class="col-key">
                    <button class="shortcut-key-btn ${isRecording ? 'recording-btn' : ''}" data-action-id="${id}"></button>
                  </span>
                  <span class="col-act">
                    <button class="shortcut-reset-item-btn" data-reset-id="${id}" title="Reset to ${def.defaultKey}">↺</button>
                  </span>
                </div>
              `
            }).join('')}
          </div>
        </div>
        <div class="modal-footer">
          <button id="shortcut-reset-all-btn" class="secondary-btn">Reset All to Defaults</button>
          <div style="flex: 1"></div>
          <button id="shortcut-cancel-btn" class="secondary-btn">Discard Changes</button>
          <button id="shortcut-save-btn" class="primary-btn">Save Shortcuts</button>
        </div>
    `

    panel.querySelector('.modal-body')!.scrollTop = scrollTop
    const banner = panel.querySelector('.shortcut-conflict-banner')
    if (banner) banner.textContent = conflictMessage
    panel.querySelector('#shortcut-cancel-btn')!.addEventListener('click', () => {
      reset('#shortcut-cancel-btn')
      report('Shortcut changes discarded.')
    })

    // Wire record buttons
    panel.querySelectorAll<HTMLButtonElement>('.shortcut-key-btn').forEach((btn) => {
      const id = btn.dataset.actionId!
      const key = draftShortcuts[id] || DEFAULT_SHORTCUTS[id].defaultKey
      btn.textContent = id === recordingActionId ? 'Press keys…' : key
      btn.setAttribute('aria-label', `${DEFAULT_SHORTCUTS[id].name}, ${btn.textContent}`)
      btn.addEventListener('click', () => {
        recordingActionId = id
        conflictMessage = ''
        renderContent(`.shortcut-key-btn[data-action-id="${id}"]`)
      })
    })

    // Wire individual reset buttons
    panel.querySelectorAll<HTMLButtonElement>('.shortcut-reset-item-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.resetId!
        draftShortcuts[id] = DEFAULT_SHORTCUTS[id].defaultKey
        conflictMessage = ''
        renderContent(`[data-reset-id="${id}"]`)
      })
    })

    // Reset all
    panel.querySelector('#shortcut-reset-all-btn')!.addEventListener('click', () => {
      const resetMap: Record<string, string> = {}
      for (const [k, v] of Object.entries(DEFAULT_SHORTCUTS)) {
        resetMap[k] = v.defaultKey
      }
      draftShortcuts = resetMap
      conflictMessage = ''
      renderContent('#shortcut-reset-all-btn')
    })

    // Save
    panel.querySelector('#shortcut-save-btn')!.addEventListener('click', () => {
      setShortcuts(draftShortcuts)
      report('Shortcuts saved.')
    })

    if (focus) panel.querySelector<HTMLButtonElement>(focus)?.focus()
  }

  function stopRecording(): void {
    if (recordingActionId) {
      recordingActionId = null
      renderContent()
    }
  }

  function reset(focus?: string): void {
    draftShortcuts = getShortcuts()
    recordingActionId = null
    conflictMessage = ''
    renderContent(focus)
  }

  panel.addEventListener('keydown', (e) => {
    const action = recordingActionId
    if (!action || !(e.target instanceof HTMLElement) || !e.target.classList.contains('recording-btn')) return
    e.preventDefault()
    e.stopPropagation()

    const focus = `.shortcut-key-btn[data-action-id="${action}"]`
    if (e.key === 'Escape') {
      recordingActionId = null
      renderContent(focus)
      return
    }

    const combination = formatEventAsShortcut(e)
    if (!combination) return // modifier key alone

    // Check conflict
    const conflicting = Object.entries(draftShortcuts).find(
      ([id, key]) => id !== action && key.toLowerCase() === combination.toLowerCase()
    )

    if (conflicting) {
      conflictMessage = `Warning: "${combination}" was already used for "${DEFAULT_SHORTCUTS[conflicting[0]]?.name || conflicting[0]}".`
    } else {
      conflictMessage = ''
    }

    draftShortcuts[action] = combination
    recordingActionId = null
    renderContent(focus)
  }, true)

  renderContent()
  return { reset, stopRecording }
}

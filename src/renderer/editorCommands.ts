export function initEditorCommands(trigger: HTMLButtonElement): void {
  const group = trigger.parentElement!
  const commands = group.querySelector<HTMLElement>('#editor-commands')!
  let pointerInside = false
  let keyboardOpen = false
  let hideTimer: ReturnType<typeof setTimeout> | undefined

  function show(): void {
    clearTimeout(hideTimer)
    commands.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    trigger.tabIndex = -1
  }

  function hide(): void {
    clearTimeout(hideTimer)
    keyboardOpen = false
    trigger.tabIndex = 0
    if (commands.contains(document.activeElement)) trigger.focus({ preventScroll: true })
    commands.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
  }

  group.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return
    pointerInside = true
    show()
  })
  group.addEventListener('pointerleave', () => {
    pointerInside = false
    if (!keyboardOpen) hideTimer = setTimeout(hide, 180)
  })
  trigger.addEventListener('click', (event) => {
    show()
    if (event.detail === 0 || !pointerInside) {
      keyboardOpen = true
      commands.querySelector<HTMLButtonElement>('button:enabled')?.focus()
    }
  })
  group.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !commands.hidden) {
      event.preventDefault()
      event.stopPropagation()
      hide()
    } else if (event.key === 'Tab' && !commands.hidden) {
      keyboardOpen = true
      clearTimeout(hideTimer)
    }
  })
  group.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node) || !group.contains(event.relatedTarget)) {
      keyboardOpen = false
      if (!pointerInside) hide()
    }
  })
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && !group.contains(event.target) && !commands.hidden) hide()
  }, true)
  window.addEventListener('blur', hide)
}

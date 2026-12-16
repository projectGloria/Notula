const scrollPanes = '#editor, #folder-entries, #drafts, .reader-wrap, .modal-body, .markdown-preview pre'
const scrollRevealMs = 750
const hoverReach = 8
const hoverLeaveMs = 200

function distanceToTrack(coordinate: number, start: number, end: number): number {
  return end > start ? Math.max(start - coordinate, coordinate - end, 0) : Infinity
}

function trackAt(pane: HTMLElement, event: PointerEvent): 'horizontal' | 'vertical' | undefined {
  const bounds = pane.getBoundingClientRect()
  const x = event.clientX - bounds.left
  const y = event.clientY - bounds.top
  const clientRight = pane.clientLeft + pane.clientWidth
  const clientBottom = pane.clientTop + pane.clientHeight
  const inClientX = x >= pane.clientLeft && x < clientRight
  const inClientY = y >= pane.clientTop && y < clientBottom
  if (x > pane.clientLeft + hoverReach && x < clientRight - hoverReach && y < clientBottom - hoverReach) return

  const style = getComputedStyle(pane)
  let vertical = Infinity
  let horizontal = Infinity
  if (inClientY && pane.scrollHeight > pane.clientHeight) {
    vertical = Math.min(
      distanceToTrack(x, parseFloat(style.borderLeftWidth), pane.clientLeft),
      distanceToTrack(x, clientRight, pane.offsetWidth - parseFloat(style.borderRightWidth))
    )
  }
  if (inClientX && pane.scrollWidth > pane.clientWidth) {
    horizontal = distanceToTrack(y, clientBottom, pane.offsetHeight - parseFloat(style.borderBottomWidth))
  }
  if (Math.min(vertical, horizontal) <= hoverReach) return vertical <= horizontal ? 'vertical' : 'horizontal'
}

export function initScrollbarVisibility(): void {
  let hoveredPane: HTMLElement | undefined
  let hoverTimer: ReturnType<typeof setTimeout> | undefined
  const positions = new WeakMap<HTMLElement, { top: number; timer?: ReturnType<typeof setTimeout> }>()

  function cancelHoverTimer(): void {
    clearTimeout(hoverTimer)
    hoverTimer = undefined
  }

  function clearHover(): void {
    cancelHoverTimer()
    if (hoveredPane) delete hoveredPane.dataset.scrollbarHover
    hoveredPane = undefined
  }

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return
    const pane = event.target instanceof Element ? event.target.closest<HTMLElement>(scrollPanes) : null
    const track = pane ? trackAt(pane, event) : undefined
    if (!pane || !track) {
      if (hoveredPane && hoverTimer === undefined) hoverTimer = setTimeout(clearHover, hoverLeaveMs)
      return
    }
    if (pane !== hoveredPane) {
      clearHover()
      hoveredPane = pane
    } else cancelHoverTimer()
    if (pane.dataset.scrollbarHover !== track) pane.dataset.scrollbarHover = track
  }, { capture: true, passive: true })

  document.documentElement.addEventListener('pointerleave', clearHover)
  window.addEventListener('blur', clearHover)

  // Capture scroll events from both permanent panes and panels added later.
  document.addEventListener('scroll', ({ target }) => {
    if (!(target instanceof HTMLElement) || !target.matches(scrollPanes)) return
    const position = positions.get(target) ?? { top: 0 }
    if (target.scrollTop === position.top) return
    position.top = target.scrollTop
    target.dataset.scrollbarScrolling = 'vertical'
    clearTimeout(position.timer)
    position.timer = setTimeout(() => { delete target.dataset.scrollbarScrolling }, scrollRevealMs)
    positions.set(target, position)
  }, { capture: true, passive: true })
}

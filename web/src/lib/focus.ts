/** 弹层焦点管理辅助。 */

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function getFocusable(container: HTMLElement | null | undefined): HTMLElement[] {
  if (!container) return []
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true' && el.getClientRects().length > 0,
  )
}

/** 在弹层内循环 Tab 焦点；若焦点不在弹层内则拉回第一个可聚焦元素。 */
export function trapTabKey(ev: KeyboardEvent, container: HTMLElement | null | undefined): void {
  if (ev.key !== 'Tab') return
  const focusable = getFocusable(container)
  if (!focusable.length) {
    ev.preventDefault()
    container?.focus()
    return
  }
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  const active = document.activeElement as HTMLElement | null
  if (ev.shiftKey) {
    if (active === first || !container?.contains(active)) {
      ev.preventDefault()
      last.focus()
    }
  } else if (active === last || !container?.contains(active)) {
    ev.preventDefault()
    first.focus()
  }
}

import { defineStore } from 'pinia'
import { nextTick, reactive, ref, shallowRef } from 'vue'

export interface ToastItem {
  id: number
  text: string
}

export interface TriggerRect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

let toastSeq = 0

export const useUiStore = defineStore('ui', () => {
  const toasts = ref<ToastItem[]>([])
  const toastTimers = new Map<number, number>()

  // 设置弹窗由 AppHeader 与单字页菜单共用
  const settingsOpen = ref(false)
  function openSettings(): void {
    settingsOpen.value = true
  }
  function closeSettings(): void {
    settingsOpen.value = false
  }

  function dismissToast(id: number): void {
    toasts.value = toasts.value.filter((t) => t.id !== id)
    const timer = toastTimers.get(id)
    if (timer) {
      window.clearTimeout(timer)
      toastTimers.delete(id)
    }
  }

  function showToast(text: string, duration = 2600): void {
    const id = ++toastSeq
    toasts.value = [...toasts.value.slice(-1), { id, text }]
    const timer = window.setTimeout(() => dismissToast(id), duration)
    toastTimers.set(id, timer)
  }

  // 汉字小卡片（浮层）
  const popover = reactive<{
    open: boolean
    char: string
    triggerRect: TriggerRect | null
    isMobile: boolean
  }>({
    open: false,
    char: '',
    triggerRect: null,
    isMobile: false,
  })
  const returnFocusEl = shallowRef<HTMLElement | null>(null)
  const triggerEl = shallowRef<HTMLElement | null>(null)

  function openPopover(ch: string, el?: HTMLElement | null): void {
    if (typeof window === 'undefined') return
    const wasOpen = popover.open
    popover.char = ch
    popover.open = true
    popover.isMobile = window.matchMedia('(max-width: 640px)').matches
    if (el) {
      if (!wasOpen || !el.closest('[data-hz-popover]')) triggerEl.value = el
      const r = el.getBoundingClientRect()
      popover.triggerRect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
      const insidePopover = !!el.closest('[data-hz-popover]')
      if (!wasOpen || !insidePopover) returnFocusEl.value = el
    } else if (!wasOpen) {
      popover.triggerRect = null
      const active = document.activeElement
      returnFocusEl.value = active instanceof HTMLElement ? active : null
    }
  }

  function switchPopoverChar(ch: string): void {
    if (!popover.open) return
    popover.char = ch
  }

  function closePopover(): void {
    if (!popover.open) return
    popover.open = false
    const target = returnFocusEl.value
    returnFocusEl.value = null
    nextTick(() => {
      if (target && target.isConnected) {
        try {
          target.focus({ preventScroll: true })
        } catch {
          /* 忽略 */
        }
      }
    })
  }

  return {
    toasts,
    showToast,
    dismissToast,
    settingsOpen,
    openSettings,
    closeSettings,
    popover,
    triggerEl,
    openPopover,
    switchPopoverChar,
    closePopover,
  }
})

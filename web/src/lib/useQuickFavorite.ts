/** 长按（移动端）或右键（桌面端）快速收藏。 */
import { onBeforeUnmount } from 'vue'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'

export function useQuickFavorite() {
  const saved = useSavedStore()
  const ui = useUiStore()
  let timer: number | null = null
  let longPressed = false
  let startX = 0
  let startY = 0

  function cancelTimer(): void {
    if (timer !== null) {
      window.clearTimeout(timer)
      timer = null
    }
  }

  function toggle(ch: string): void {
    const on = saved.toggleFavorite(ch)
    ui.showToast(on ? `已收藏“${ch}”` : `已取消收藏“${ch}”`)
  }

  function onPointerDown(ev: PointerEvent, ch: string): void {
    if (ev.pointerType === 'mouse' && ev.button !== 0) {
      // 新的右键操作：清除上一次右键留下的长按标记，保证可以再次切换收藏
      longPressed = false
      return
    }
    longPressed = false
    startX = ev.clientX
    startY = ev.clientY
    cancelTimer()
    timer = window.setTimeout(() => {
      timer = null
      longPressed = true
      toggle(ch)
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(12)
      } catch {
        /* 忽略 */
      }
    }, 550)
  }

  function onPointerMove(ev: PointerEvent): void {
    if (timer === null) return
    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 10) cancelTimer()
  }

  function onPointerUp(): void {
    cancelTimer()
  }

  function onPointerCancel(): void {
    cancelTimer()
    longPressed = false
  }

  function onPointerLeave(): void {
    cancelTimer()
  }

  function onClickCapture(ev: MouseEvent): void {
    if (longPressed) {
      ev.preventDefault()
      ev.stopPropagation()
      longPressed = false
    }
  }

  function onContextMenu(ev: MouseEvent, ch: string): void {
    ev.preventDefault()
    cancelTimer()
    if (longPressed) return // 长按已经触发过收藏，避免重复切换
    longPressed = true
    toggle(ch)
  }

  onBeforeUnmount(cancelTimer)

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    onClickCapture,
    onContextMenu,
  }
}

export type QuickFavoriteHandlers = ReturnType<typeof useQuickFavorite>

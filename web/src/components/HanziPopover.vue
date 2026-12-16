<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useCatalogStore } from '../stores/catalog'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'
import { levelLabel } from '../lib/labels'
import { syllableAudioUrl } from '../lib/audio'
import AppIcon from './AppIcon.vue'

const catalog = useCatalogStore()
const saved = useSavedStore()
const ui = useUiStore()
const router = useRouter()

const closeBtn = ref<HTMLButtonElement | null>(null)
const popoverEl = ref<HTMLElement | null>(null)
const position = ref<{ left: number; top: number }>({ left: 0, top: 0 })
const playing = ref(false)
const audioError = ref(false)
let audio: HTMLAudioElement | null = null

const ch = computed(() => ui.popover.char)
const info = computed(() => (ch.value ? catalog.find(ch.value) : undefined))
const pinyinText = computed(() => info.value?.p.join(' / ') ?? '')
const levelText = computed(() => (info.value ? levelLabel(info.value.l) : ''))
const radicalText = computed(() => info.value?.r ?? '')
const hasContent = computed(() => info.value?.h === 1)
const isFav = computed(() => saved.isFavorite(ch.value))

/** 同部首的其他字（最多 8 个），用于在小卡片内连续点击切换 */
const sameRadical = computed(() => {
  const r = info.value?.r
  if (!r) return []
  const list = (catalog.byRadical.get(r) ?? []).filter((c) => c.c !== ch.value)
  const curStroke = info.value?.s ?? 0
  return [...list].sort((a, b) => Math.abs(a.s - curStroke) - Math.abs(b.s - curStroke) || a.s - b.s || a.o - b.o).slice(0, 8)
})

const audioKey = computed(() => info.value?.n?.[0] ?? '')
const audioLabel = computed(() => `朗读“${ch.value}”${pinyinText.value ? '的读音 ' + pinyinText.value.split(' / ')[0] : ''}`)

const popoverStyle = computed(() => {
  if (ui.popover.isMobile) return {}
  return { left: `${position.value.left}px`, top: `${position.value.top}px` }
})

function stopAudio(): void {
  if (audio) {
    try {
      audio.pause()
      audio.src = ''
    } catch {
      /* 忽略 */
    }
    audio = null
  }
  playing.value = false
}

function playAudio(): void {
  if (!audioKey.value || audioError.value) return
  stopAudio()
  try {
    const a = new Audio(syllableAudioUrl(audioKey.value))
    audio = a
    a.addEventListener('ended', () => {
      playing.value = false
    })
    a.addEventListener('error', () => {
      playing.value = false
      audioError.value = true
      ui.showToast('音频不可用')
    })
    const p = a.play()
    if (p && typeof p.then === 'function') {
      playing.value = true
      p.then(() => {
        playing.value = true
      }).catch(() => {
        playing.value = false
        audioError.value = true
        ui.showToast('音频不可用')
      })
    }
  } catch {
    audioError.value = true
    ui.showToast('音频不可用')
  }
}

function updatePosition(): void {
  if (!ui.popover.open) return
  ui.popover.isMobile = window.matchMedia('(max-width: 640px)').matches
  if (ui.popover.isMobile) return
  const r = ui.triggerEl?.isConnected ? ui.triggerEl.getBoundingClientRect() : ui.popover.triggerRect
  if (!r) return
  const el = popoverEl.value
  const w = el?.offsetWidth ?? 304
  const h = el?.offsetHeight ?? 280
  let left = r.left + r.width / 2 - w / 2
  left = Math.max(10, Math.min(left, window.innerWidth - w - 10))
  let top = r.bottom + 10
  if (top + h > window.innerHeight - 10) {
    top = r.top - h - 10
    if (top < 10) top = Math.max(10, window.innerHeight - h - 10)
  }
  position.value = { left, top }
}

function onDocPointerDown(ev: PointerEvent): void {
  if (!ui.popover.open) return
  const target = ev.target as Element | null
  if (!target) return
  if (target.closest('[data-hz-popover]')) return
  if (target.closest('[data-hz]')) return // 由正文汉字自己负责切换，不关闭卡片
  ui.closePopover()
}

function onDocKeydown(ev: KeyboardEvent): void {
  if (!ui.popover.open) return
  if (ev.key === 'Escape') {
    ev.preventDefault()
    ui.closePopover()
  }
}

function onViewportChange(): void {
  if (ui.popover.open) updatePosition()
}

function switchChar(next: string): void {
  ui.switchPopoverChar(next)
  audioError.value = false
  stopAudio()
  nextTick(() => {
    closeBtn.value?.focus({ preventScroll: true })
    updatePosition()
  })
}

function toggleFav(): void {
  const now = saved.toggleFavorite(ch.value)
  ui.showToast(now ? `已收藏“${ch.value}”` : `已取消收藏“${ch.value}”`)
}

function goDetail(): void {
  const target = ch.value
  ui.closePopover()
  router.push(`/char/${encodeURIComponent(target)}`)
}

watch(
  () => ui.popover.open,
  (open) => {
    if (open) {
      audioError.value = false
      stopAudio()
      nextTick(() => {
        updatePosition()
        closeBtn.value?.focus({ preventScroll: true })
      })
    } else {
      stopAudio()
    }
  }
)

watch(ch, () => {
  audioError.value = false
  stopAudio()
  nextTick(() => updatePosition())
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('keydown', onDocKeydown)
  window.addEventListener('resize', onViewportChange)
  window.addEventListener('scroll', onViewportChange, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('keydown', onDocKeydown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
  stopAudio()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="ui.popover.open && ch"
      ref="popoverEl"
      class="hz-popover"
      data-hz-popover
      role="dialog"
      aria-modal="false"
      aria-label="汉字小卡片"
      :style="popoverStyle"
    >
      <div class="hz-popover__head">
        <div class="hz-popover__glyph" aria-hidden="true">{{ ch }}</div>
        <div class="hz-popover__info">
          <div class="hz-popover__py">{{ pinyinText || '暂无读音' }}</div>
          <div v-if="info" class="hz-popover__meta">
            {{ levelText }} · 部首 {{ radicalText }} · {{ info.s }} 画
          </div>
          <div v-else class="hz-popover__meta">目录中暂无这个字</div>
        </div>
        <button ref="closeBtn" type="button" class="icon-btn hz-popover__close" aria-label="关闭汉字小卡片" @click="ui.closePopover()">
          <AppIcon name="close" />
        </button>
      </div>

      <div class="hz-popover__actions">
        <button
          type="button"
          class="btn btn-soft btn-sm"
          :disabled="!audioKey || audioError"
          :aria-label="audioError ? '音频不可用' : playing ? `${audioLabel}，正在朗读，点击重新播放` : audioLabel"
          @click="playAudio"
        >
          <AppIcon name="speaker" :size="18" />
          {{ audioError ? '音频不可用' : playing ? '正在朗读' : '朗读' }}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" :aria-pressed="isFav" @click="toggleFav">
          <AppIcon :name="isFav ? 'heart-filled' : 'heart'" :size="18" />
          {{ isFav ? '已收藏' : '收藏' }}
        </button>
        <button type="button" class="btn btn-primary btn-sm" @click="goDetail">
          查看详情
          <AppIcon name="chevron-right" :size="16" />
        </button>
      </div>

      <div v-if="sameRadical.length" class="hz-popover__more">
        <div class="hz-popover__more-label">同部首“{{ radicalText }}”的字 · 点一下接着看</div>
        <div class="hz-popover__chips">
          <button
            v-for="c in sameRadical"
            :key="c.c"
            type="button"
            class="hz-popover__chip"
            :data-hz="c.c"
            :aria-label="`切换到“${c.c}”`"
            @click="switchChar(c.c)"
          >
            {{ c.c }}
          </button>
        </div>
      </div>
      <p v-if="hasContent" class="hz-popover__note">点击正文里其他带下划线的汉字，也能接着切换。</p>
    </div>
  </Teleport>
</template>

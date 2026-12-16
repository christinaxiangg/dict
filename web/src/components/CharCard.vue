<script setup lang="ts">
import { computed } from 'vue'
import type { IndexChar } from '../lib/data'
import type { MatchedSyllable } from '../lib/search'
import { levelLabel } from '../lib/labels'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'
import { useQuickFavorite } from '../lib/useQuickFavorite'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  item: IndexChar
  matched?: MatchedSyllable[]
  active?: boolean
  optionId?: string
}>()

const saved = useSavedStore()
const ui = useUiStore()
const quick = useQuickFavorite()

const fav = computed(() => saved.isFavorite(props.item.c))

const to = computed(() => {
  const first = props.matched?.[0]
  if (first) return `/char/${encodeURIComponent(props.item.c)}?reading=${encodeURIComponent(first.pinyin)}`
  return `/char/${encodeURIComponent(props.item.c)}`
})

const matchClass = (index: number): string => {
  const m = props.matched?.find((x) => x.index === index)
  if (m) return m.kind === 'exact' ? 'py-exact' : 'py-ignore'
  return props.matched?.length ? 'py-dim' : ''
}

function toggleFav(): void {
  const on = saved.toggleFavorite(props.item.c)
  ui.showToast(on ? `已收藏“${props.item.c}”` : `已取消收藏“${props.item.c}”`)
}
</script>

<template>
  <li class="char-card" :class="[`lv-${item.l}`, { 'is-active': active }]">
    <router-link
      :id="optionId"
      :to="to"
      class="char-card__main"
      @pointerdown="quick.onPointerDown($event, item.c)"
      @pointermove="quick.onPointerMove"
      @pointerup="quick.onPointerUp"
      @pointercancel="quick.onPointerCancel"
      @pointerleave="quick.onPointerLeave"
      @click.capture="quick.onClickCapture"
      @contextmenu="quick.onContextMenu($event, item.c)"
    >
      <span class="char-card__glyph" :class="{ 'has-content': item.h }">{{ item.c }}</span>
      <span class="char-card__body">
        <span class="char-card__pinyin">
          <span v-for="(p, i) in item.p" :key="i" :class="matchClass(i)">{{ p }}</span>
        </span>
        <span class="char-card__meta">
          <span class="badge badge--level">{{ levelLabel(item.l) }}</span>
          <span class="badge">部首 {{ item.r }}</span>
          <span class="badge">{{ item.s }} 画</span>
          <span v-if="!item.h" class="badge">编写中</span>
        </span>
      </span>
    </router-link>
    <div class="char-card__side">
      <button
        type="button"
        class="icon-btn char-card__fav"
        :class="{ 'is-fav': fav }"
        :aria-pressed="fav"
        :aria-label="fav ? `取消收藏“${item.c}”` : `收藏“${item.c}”`"
        @click="toggleFav"
      >
        <AppIcon :name="fav ? 'heart-filled' : 'heart'" />
      </button>
    </div>
  </li>
</template>

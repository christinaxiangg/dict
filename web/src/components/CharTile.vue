<script setup lang="ts">
import { computed } from 'vue'
import type { IndexChar } from '../lib/data'
import { levelLabel } from '../lib/labels'
import { useSavedStore } from '../stores/saved'
import { useQuickFavorite } from '../lib/useQuickFavorite'

const props = defineProps<{
  item: IndexChar
  to: string
}>()

const saved = useSavedStore()
const quick = useQuickFavorite()

const viewed = computed(() => saved.isViewed(props.item.c))
const fav = computed(() => saved.isFavorite(props.item.c))
const label = computed(
  () =>
    `${props.item.c}，${props.item.p.join('、')}，${levelLabel(props.item.l)}${props.item.h ? '' : '，内容编写中'}${viewed.value ? '，已查看' : ''}${fav.value ? '，已收藏' : ''}`,
)
</script>

<template>
  <router-link
    :to="to"
    class="char-tile"
    :class="[`lv-${item.l}`, { 'is-viewed': viewed }]"
    :aria-label="label"
    @pointerdown="quick.onPointerDown($event, item.c)"
    @pointermove="quick.onPointerMove"
    @pointerup="quick.onPointerUp"
    @pointercancel="quick.onPointerCancel"
    @pointerleave="quick.onPointerLeave"
    @click.capture="quick.onClickCapture"
    @contextmenu="quick.onContextMenu($event, item.c)"
  >
    <span class="char-tile__char" aria-hidden="true">{{ item.c }}</span>
    <span class="char-tile__bar" aria-hidden="true"></span>
    <span v-if="viewed" class="char-tile__check" aria-hidden="true"></span>
    <span v-if="fav" class="char-tile__fav" aria-hidden="true"></span>
  </router-link>
</template>

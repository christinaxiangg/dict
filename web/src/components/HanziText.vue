<script setup lang="ts">
import { computed } from 'vue'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'
import { isHanziChar } from '../lib/pinyin'

// 注意：布尔 prop 不传时 Vue 会当成 false，这里必须显式默认 true，否则正文里的汉字不会变成可点击小卡片
const props = withDefaults(
  defineProps<{
    item: { t: string; py: (string | null)[] }
    clickable?: boolean
    as?: string
  }>(),
  { clickable: true },
)

const saved = useSavedStore()
const ui = useUiStore()

interface Cell {
  ch: string
  py: string | null
  hanzi: boolean
  index: number
}

const cells = computed<Cell[]>(() => {
  const chars = Array.from(props.item.t)
  return chars.map((ch, index) => ({
    ch,
    py: props.item.py?.[index] ?? null,
    hanzi: isHanziChar(ch) && props.item.py?.[index] !== null && props.item.py?.[index] !== undefined,
    index,
  }))
})

const clickable = computed(() => props.clickable)

function act(ch: string, el: EventTarget | null): void {
  if (!clickable.value || !el) return
  ui.openPopover(ch, el as HTMLElement)
}
</script>

<template>
  <component
    :is="as ?? 'p'"
    class="ruby-line"
    :class="{ 'no-pinyin': !saved.pinyinOn }"
  >
    <template v-for="cell in cells" :key="cell.index">
      <ruby
        v-if="cell.hanzi && clickable"
        class="hz hz-click"
        :data-hz="cell.ch"
        role="button"
        tabindex="0"
        @click.stop="act(cell.ch, $event.currentTarget)"
        @keydown.enter.prevent="act(cell.ch, $event.currentTarget)"
        @keydown.space.prevent="act(cell.ch, $event.currentTarget)"
      >{{ cell.ch }}<rt v-if="saved.pinyinOn">{{ cell.py }}</rt></ruby>
      <ruby v-else-if="cell.hanzi" class="hz" :data-hz="cell.ch">{{ cell.ch }}<rt v-if="saved.pinyinOn">{{ cell.py }}</rt></ruby>
      <span v-else class="punct">{{ cell.ch }}</span>
    </template>
  </component>
</template>

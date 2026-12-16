<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useCatalogStore } from '../stores/catalog'
import { hasHanzi, isHanziChar } from '../lib/pinyin'
import { searchByPinyin } from '../lib/search'
import { levelLabel } from '../lib/labels'
import type { IndexChar } from '../lib/data'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  modelValue: string
  showSuggestions?: boolean
  autofocus?: boolean
  placeholder?: string
  activeDescendant?: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'submit', value: string): void
}>()

const catalog = useCatalogStore()
const router = useRouter()
const uid = useId()
const listId = `${uid}-suggestions`

const rootEl = ref<HTMLDivElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const open = ref(false)
const activeIndex = ref(-1)

const suggestions = computed<IndexChar[]>(() => {
  if (!props.showSuggestions) return []
  const q = props.modelValue.trim()
  if (!q) return []
  if (hasHanzi(q)) {
    const out: IndexChar[] = []
    for (const ch of Array.from(q)) {
      if (!isHanziChar(ch)) continue
      const direct = catalog.find(ch)
      if (direct && !out.some((x) => x.c === direct.c)) out.push(direct)
      else if (!direct) {
        // 可能是部首：列出该部首下前几个字
        for (const c of catalog.charsOfRadical(ch).slice(0, 6)) {
          if (!out.some((x) => x.c === c.c)) out.push(c)
        }
      }
    }
    return out.slice(0, 6)
  }
  return searchByPinyin(catalog.chars, q)
    .slice(0, 6)
    .map((h) => h.item)
})

const showList = computed(() => !!props.showSuggestions && open.value && suggestions.value.length > 0 && props.modelValue.trim().length > 0)

watch(suggestions, () => {
  activeIndex.value = -1
})

function onInput(ev: Event): void {
  const value = (ev.target as HTMLInputElement).value
  emit('update:modelValue', value)
  open.value = true
}

function goChar(ch: string): void {
  open.value = false
  activeIndex.value = -1
  router.push(`/char/${encodeURIComponent(ch)}`)
}

function routeFor(value: string): string {
  const q = value.trim()
  const chars = Array.from(q)
  if (chars.length === 1 && isHanziChar(chars[0]) && catalog.find(chars[0])) {
    return `/char/${encodeURIComponent(chars[0])}`
  }
  return `/search?q=${encodeURIComponent(q)}`
}

function onSubmit(): void {
  const q = props.modelValue.trim()
  if (!q) {
    inputEl.value?.focus()
    return
  }
  if (showList.value && activeIndex.value >= 0 && suggestions.value[activeIndex.value]) {
    goChar(suggestions.value[activeIndex.value].c)
    return
  }
  open.value = false
  emit('submit', q)
  router.push(routeFor(q))
}

function onKeydown(ev: KeyboardEvent): void {
  if (ev.key === 'ArrowDown') {
    if (!props.showSuggestions || suggestions.value.length === 0) return
    ev.preventDefault()
    open.value = true
    activeIndex.value = (activeIndex.value + 1) % suggestions.value.length
  } else if (ev.key === 'ArrowUp') {
    if (!props.showSuggestions || suggestions.value.length === 0) return
    ev.preventDefault()
    open.value = true
    activeIndex.value = activeIndex.value <= 0 ? suggestions.value.length - 1 : activeIndex.value - 1
  } else if (ev.key === 'Escape') {
    open.value = false
    activeIndex.value = -1
  }
}

function onFocus(): void {
  if (props.showSuggestions && props.modelValue.trim()) open.value = true
}

function onDocPointerDown(ev: PointerEvent): void {
  if (!open.value) return
  const target = ev.target as Node | null
  if (target && rootEl.value && !rootEl.value.contains(target)) open.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown, true)
  if (props.autofocus) {
    const isFinePointer = window.matchMedia('(min-width: 760px) and (pointer: fine)').matches
    if (isFinePointer) {
      nextTick(() => inputEl.value?.focus({ preventScroll: true }))
    }
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
})
</script>

<template>
  <div ref="rootEl" class="search-box">
    <form class="search-form" role="search" @submit.prevent="onSubmit">
      <AppIcon name="search" class="search-form__icon" />
      <input
        ref="inputEl"
        class="search-input"
        type="search"
        :value="modelValue"
        :placeholder="placeholder ?? '汉字或拼音，如 行 或 hao'"
        aria-label="搜索汉字或拼音"
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        enterkeyhint="search"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="showList"
        :aria-controls="showList ? listId : undefined"
        :aria-activedescendant="showList && activeIndex >= 0 ? `${uid}-opt-${activeIndex}` : activeDescendant"
        @input="onInput"
        @keydown="onKeydown"
        @focus="onFocus"
      />
      <button type="submit" class="search-submit">查字</button>
    </form>

    <ul v-if="showList" :id="listId" class="suggestions" role="listbox" aria-label="搜索建议">
      <li v-for="(item, index) in suggestions" :key="item.c" role="presentation">
        <button
          :id="`${uid}-opt-${index}`"
          type="button"
          role="option"
          :aria-selected="index === activeIndex"
          class="suggestion"
          :class="{ 'is-active': index === activeIndex }"
          tabindex="-1"
          @mouseenter="activeIndex = index"
          @click="goChar(item.c)"
        >
          <span class="suggestion__char" aria-hidden="true">{{ item.c }}</span>
          <span class="suggestion__py">{{ item.p.join(' / ') }}</span>
          <span class="suggestion__level">{{ levelLabel(item.l) }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

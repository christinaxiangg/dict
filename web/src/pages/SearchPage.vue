<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useCatalogStore } from '../stores/catalog'
import { DataError, fetchWordsStartingWith, type IndexChar, type WordEntry } from '../lib/data'
import { extractHanzi, hasHanzi, isHanziChar, parseSyllable, type Tone } from '../lib/pinyin'
import { charsOfRadical, searchByPinyin } from '../lib/search'
import SearchBox from '../components/SearchBox.vue'
import CharCard from '../components/CharCard.vue'
import WordCard from '../components/WordCard.vue'
import ErrorCard from '../components/ErrorCard.vue'
import EmptyCard from '../components/EmptyCard.vue'
import AppIcon from '../components/AppIcon.vue'

const PAGE_SIZE = 50
const TONE_NAMES = ['轻声', '第一声', '第二声', '第三声', '第四声']

const route = useRoute()
const router = useRouter()
const catalog = useCatalogStore()

const query = ref(typeof route.query.q === 'string' ? route.query.q : '')
const visibleCount = ref(PAGE_SIZE)
const activeIndex = ref(-1)
const wordMatches = ref<WordEntry[]>([])
const wordLoading = ref(false)
const wordError = ref('')
let wordReq = 0
let urlTimer: number | null = null

const term = computed(() => query.value.trim())

watch(query, (val) => {
  if (urlTimer !== null) window.clearTimeout(urlTimer)
  urlTimer = window.setTimeout(() => {
    const current = typeof route.query.q === 'string' ? route.query.q : ''
    if (current !== val) {
      router.replace({ path: '/search', query: val.trim() ? { q: val } : {} })
    }
  }, 120)
  visibleCount.value = PAGE_SIZE
  activeIndex.value = -1
})

watch(
  () => route.query.q,
  (val) => {
    const q = typeof val === 'string' ? val : ''
    if (q !== query.value) query.value = q
  },
)

onBeforeUnmount(() => {
  if (urlTimer !== null) window.clearTimeout(urlTimer)
})

const hanziMode = computed(() => hasHanzi(term.value))
const singleChar = computed(() => {
  const arr = Array.from(term.value)
  return arr.length === 1 && isHanziChar(arr[0]) ? arr[0] : null
})

/** 输入单个汉字且该字在字表中：直接进入单字页 */
const singleRedirect = computed(() => !!singleChar.value && catalog.loaded && !!catalog.find(singleChar.value))

watch(
  [() => catalog.loaded, singleChar],
  () => {
    if (singleRedirect.value && singleChar.value) {
      router.replace(`/char/${encodeURIComponent(singleChar.value)}`)
    }
  },
  { immediate: true },
)

const radicalInfo = computed(() => {
  if (!catalog.loaded || !singleChar.value) return undefined
  if (catalog.find(singleChar.value)) return undefined
  return catalog.radicalInfo(singleChar.value)
})
const radicalMode = computed(() => !!radicalInfo.value)

/** 汉字模式下的字卡结果（部首模式时列全部同部首字） */
const hanziResults = computed<IndexChar[]>(() => {
  if (!hanziMode.value || !catalog.loaded || singleRedirect.value) return []
  if (radicalInfo.value && singleChar.value) {
    return charsOfRadical(catalog.chars, singleChar.value, radicalInfo.value.s)
  }
  const out: IndexChar[] = []
  for (const ch of extractHanzi(term.value)) {
    const item = catalog.find(ch)
    if (item) out.push(item)
  }
  return out
})

const missingHanzi = computed(() => {
  if (!hanziMode.value || radicalMode.value || !catalog.loaded) return []
  return extractHanzi(term.value).filter((ch) => !catalog.find(ch))
})

const firstChar = computed(() => Array.from(term.value)[0] ?? '')
const wantWord = computed(
  () =>
    catalog.loaded &&
    hanziMode.value &&
    !radicalMode.value &&
    !singleRedirect.value &&
    Array.from(term.value).length >= 2 &&
    isHanziChar(firstChar.value),
)

async function loadWord(): Promise<void> {
  const req = ++wordReq
  wordMatches.value = []
  wordError.value = ''
  if (!wantWord.value) {
    wordLoading.value = false
    return
  }
  wordLoading.value = true
  try {
    const found = await fetchWordsStartingWith(firstChar.value, term.value)
    if (req === wordReq) wordMatches.value = found
  } catch (err) {
    if (req === wordReq) wordError.value = err instanceof DataError ? err.message : '词表加载失败，请重试。'
  } finally {
    if (req === wordReq) wordLoading.value = false
  }
}

watch([term, wantWord], () => {
  loadWord()
}, { immediate: true })

const pinyinHits = computed(() => {
  if (hanziMode.value || !catalog.loaded) return []
  return searchByPinyin(catalog.chars, term.value)
})

const pinyinParsed = computed(() => parseSyllable(term.value))

const visibleHits = computed(() => pinyinHits.value.slice(0, visibleCount.value))
const remainingCount = computed(() => Math.max(0, pinyinHits.value.length - visibleCount.value))

const navigableCount = computed(() => {
  if (!catalog.loaded || !term.value) return 0
  if (hanziMode.value) return hanziResults.value.length
  return visibleHits.value.length
})

const activeDescendant = computed(() =>
  activeIndex.value >= 0 && activeIndex.value < navigableCount.value ? `result-opt-${activeIndex.value}` : undefined,
)

const toneNote = computed(() => {
  if (hanziMode.value || !term.value) return ''
  const parsed = pinyinParsed.value
  const tone: Tone | null = parsed?.tone ?? null
  if (tone === null) return '未指定声调，四种声调都会列出，声调完全匹配的排在前面'
  return `声调：${TONE_NAMES[tone]}，同声调的结果排在前面`
})

const totalSummary = computed(() => {
  if (!catalog.loaded || !term.value) return ''
  if (hanziMode.value) {
    if (singleRedirect.value) return '正在打开单字页…'
    if (radicalMode.value) return `部首“${singleChar.value}”下共找到 ${hanziResults.value.length} 个字`
    return `按字查找，共找到 ${hanziResults.value.length} 个字${missingHanzi.value.length ? `，另有 ${missingHanzi.value.length} 个字未收录` : ''}`
  }
  return `找到 ${pinyinHits.value.length} 个字`
})

const relatedWords = computed(() => {
  // 未命中时给几个示例，帮助用户换一种写法
  return [
    { q: 'hao', label: 'hao' },
    { q: 'hǎo', label: 'hǎo' },
    { q: 'hao3', label: 'hao3' },
    { q: 'xing', label: 'xing' },
  ]
})

function scrollActiveToView(): void {
  nextTick(() => {
    const id = `result-opt-${activeIndex.value}`
    document.getElementById(id)?.scrollIntoView({ block: 'nearest' })
  })
}

function openIndex(index: number): void {
  if (!catalog.loaded || index < 0) return
  if (hanziMode.value) {
    const item = hanziResults.value[index]
    if (item) router.push(`/char/${encodeURIComponent(item.c)}`)
    return
  }
  const hit = visibleHits.value[index]
  if (!hit) return
  const first = hit.matched[0]
  router.push(`/char/${encodeURIComponent(hit.item.c)}${first ? `?reading=${encodeURIComponent(first.pinyin)}` : ''}`)
}

function onKeydown(ev: KeyboardEvent): void {
  if (!catalog.loaded) return
  const target = ev.target as HTMLElement | null
  const isInput = target?.tagName === 'INPUT'
  if (ev.key === 'ArrowDown') {
    if (!navigableCount.value) return
    ev.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % navigableCount.value
    scrollActiveToView()
  } else if (ev.key === 'ArrowUp') {
    if (!navigableCount.value) return
    ev.preventDefault()
    activeIndex.value = activeIndex.value <= 0 ? navigableCount.value - 1 : activeIndex.value - 1
    scrollActiveToView()
  } else if (ev.key === 'Enter' && isInput && activeIndex.value >= 0 && activeIndex.value < navigableCount.value) {
    ev.preventDefault()
    openIndex(activeIndex.value)
  } else if (ev.key === 'Escape') {
    activeIndex.value = -1
  }
}

function loadMore(): void {
  visibleCount.value += PAGE_SIZE
}

function onFormSubmit(): void {
  activeIndex.value = -1
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">查字</h1>
      <p class="page-sub">输入汉字、拼音或部首，比如 行、hao、hǎo、hao3 或 彳。</p>
    </div>

    <div @keydown="onKeydown">
      <SearchBox
        v-model="query"
        :show-suggestions="false"
        :active-descendant="activeDescendant"
        placeholder="汉字或拼音，如 行 或 hao"
        @submit="onFormSubmit"
      />
    </div>

    <ErrorCard v-if="catalog.error" class="section" :desc="catalog.errorDetail" @retry="catalog.load(true)" />

    <template v-else>
      <p v-if="term && !catalog.error" class="search-status" role="status" aria-live="polite">
        <span>{{ catalog.loading && !catalog.loaded ? '正在加载字表…' : totalSummary }}</span>
        <span v-if="toneNote" class="badge">{{ toneNote }}</span>
      </p>

      <!-- 尚未输入 -->
      <div v-if="!term" class="section">
        <EmptyCard title="想查哪个字？" desc="输入一个汉字会直接进入单字页；输入词语会列出其中的每个字，并在词表中查找词语卡片；输入拼音时，hao、hǎo、hao3 都可以。" icon="search">
          <router-link v-for="w in relatedWords" :key="w.q" class="chip-btn" :to="`/search?q=${encodeURIComponent(w.q)}`">{{ w.label }}</router-link>
          <router-link class="chip-btn" to="/radical">按部首查字</router-link>
        </EmptyCard>
      </div>

      <!-- 字表加载中 -->
      <div v-else-if="catalog.loading && !catalog.loaded" class="section" aria-label="正在加载搜索结果">
        <div v-for="n in 4" :key="n" class="skeleton" style="height: 92px; margin-bottom: 10px"></div>
      </div>

      <!-- 汉字模式 -->
      <template v-else-if="hanziMode">
        <!-- 单字直接跳转中 -->
        <div v-if="singleRedirect" class="section" aria-label="正在打开单字页">
          <div class="skeleton" style="height: 190px"></div>
        </div>

        <!-- 部首查字 -->
        <template v-else-if="radicalMode && radicalInfo">
          <div class="card card--pad-lg" style="margin-top: 6px">
            <div class="radical-hero">
              <span class="radical-hero__glyph" aria-hidden="true">{{ singleChar }}</span>
              <div>
                <h2 style="font-size: 22px; font-weight: 800">部首“{{ singleChar }}”</h2>
                <p style="color: var(--muted); margin-top: 4px">
                  {{ radicalInfo.s }} 画 · 共 {{ hanziResults.length }} 个字，按余下笔画从少到多排列。
                </p>
                <p style="margin-top: 8px">
                  <router-link class="btn btn-soft btn-sm" :to="`/radical/${encodeURIComponent(singleChar ?? '')}`">
                    打开部首页
                    <AppIcon name="chevron-right" :size="16" />
                  </router-link>
                </p>
              </div>
            </div>
          </div>
          <ul v-if="hanziResults.length" class="result-list" style="margin-top: 14px" aria-label="部首查字结果">
            <CharCard
              v-for="(item, i) in hanziResults"
              :key="item.c"
              :item="item"
              :active="i === activeIndex"
              :option-id="`result-opt-${i}`"
            />
          </ul>
          <EmptyCard v-else title="这个部首下暂时没有字" desc="换一个部首试试，或回到部首首页查看全部部首。" class="section">
            <router-link class="btn btn-primary" to="/radical">全部部首</router-link>
          </EmptyCard>
        </template>

        <!-- 词语或普通汉字查询 -->
        <template v-else>
          <div v-if="wantWord" class="section" style="margin-top: 6px">
            <div v-if="wordLoading" class="skeleton" style="height: 132px" aria-label="正在查找词语卡片"></div>
            <template v-else-if="wordMatches.length">
              <div class="section__head">
                <h2 class="section__title">词语：{{ term }}</h2>
              </div>
              <WordCard v-for="w in wordMatches" :key="w.w" :word="w" />
              <h3 class="word-chars-title">组成字</h3>
            </template>
            <ErrorCard v-else-if="wordError" title="词表加载失败" :desc="wordError" @retry="loadWord" />
          </div>

          <p v-if="missingHanzi.length" class="notice-card" style="margin-top: 12px" role="status">
            <AppIcon name="info" />
            <span>“{{ missingHanzi.join('、') }}”不在 3500 字表内，未显示字卡；其余组成字仍可查看。</span>
          </p>

          <ul v-if="hanziResults.length" class="result-list" style="margin-top: 12px" aria-label="字卡结果">
            <CharCard
              v-for="(item, i) in hanziResults"
              :key="item.c"
              :item="item"
              :active="i === activeIndex"
              :option-id="`result-opt-${i}`"
            />
          </ul>

          <EmptyCard
            v-else
            class="section"
            icon="search"
            :title="`没有找到“${term}”`"
            desc="这个字不在 3500 字表内，也不是常用部首。可以换一个汉字，或试试用部首查找。"
          >
            <router-link class="btn btn-primary" to="/radical">按部首查字</router-link>
            <router-link class="btn btn-ghost" to="/search?q=hao">试试拼音 hao</router-link>
          </EmptyCard>
        </template>
      </template>

      <!-- 拼音模式 -->
      <template v-else>
        <template v-if="pinyinHits.length">
          <ul class="result-list" aria-label="拼音查字结果">
            <CharCard
              v-for="(hit, i) in visibleHits"
              :key="hit.item.c"
              :item="hit.item"
              :matched="hit.matched"
              :active="i === activeIndex"
              :option-id="`result-opt-${i}`"
            />
          </ul>
          <div v-if="remainingCount > 0" style="display: flex; justify-content: center; margin-top: 16px">
            <button type="button" class="btn btn-ghost" @click="loadMore">
              加载更多（还有 {{ remainingCount }} 个）
            </button>
          </div>
        </template>

        <EmptyCard
          v-else
          class="section"
          icon="search"
          :title="`没有找到拼音“${term}”`"
          desc="可能声母或韵母写错了。换一种拼音写法试试：hao、hǎo、hao3 都可以，v 可以代替 ü；也可以用部首查找。"
        >
          <router-link v-for="w in relatedWords" :key="w.q" class="btn btn-ghost btn-sm" :to="`/search?q=${encodeURIComponent(w.q)}`">
            {{ w.label }}
          </router-link>
          <router-link class="btn btn-primary btn-sm" to="/radical">按部首查字</router-link>
        </EmptyCard>
      </template>
    </template>
  </div>
</template>

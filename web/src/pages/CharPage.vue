<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useCatalogStore } from '../stores/catalog'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'
import {
  DataError,
  clearCharCache,
  fetchCharEntry,
  type CharEntry,
  type IndexChar,
  type Reading,
} from '../lib/data'
import { charsOfRadical } from '../lib/search'
import { formatDate, levelLabel, levelName } from '../lib/labels'
import { isHanziChar } from '../lib/pinyin'
import { canSpeak, speechState, speakText, stopSpeaking, syllableAudioUrl } from '../lib/audio'
import AppIcon from '../components/AppIcon.vue'
import HanziText from '../components/HanziText.vue'
import StrokeOrder from '../components/StrokeOrder.vue'
import SpeechNote from '../components/SpeechNote.vue'
import ErrorCard from '../components/ErrorCard.vue'
import EmptyCard from '../components/EmptyCard.vue'

const route = useRoute()
const router = useRouter()
const catalog = useCatalogStore()
const saved = useSavedStore()
const ui = useUiStore()

const charParam = computed(() => {
  const p = route.params.char
  return Array.isArray(p) ? p[0] ?? '' : p ?? ''
})

const entry = ref<CharEntry | null>(null)
const loadingEntry = ref(false)
const entryError = ref<'' | 'offline' | 'other'>('')
const entryErrorDetail = ref('')
const activeReadingIndex = ref(0)
const audioError = ref(false)
const audioPlaying = ref(false)
let audio: HTMLAudioElement | null = null
let loadSeq = 0

const item = computed<IndexChar | undefined>(() => (charParam.value ? catalog.find(charParam.value) : undefined))
const validChar = computed(() => Array.from(charParam.value).length === 1 && isHanziChar(charParam.value))
const activeReading = computed<Reading | null>(() => entry.value?.readings?.[activeReadingIndex.value] ?? null)
const isFav = computed(() => (item.value ? saved.isFavorite(item.value.c) : false))

const displayPinyin = computed(() => {
  if (entry.value && activeReading.value) return activeReading.value.pinyin
  if (item.value) return item.value.p.join(' / ')
  return ''
})
const topbarPinyin = computed(() => (entry.value && activeReading.value ? activeReading.value.pinyin : item.value?.p[0] ?? ''))

const audioKey = computed(() => {
  if (entry.value && activeReading.value) return activeReading.value.audio
  return item.value?.n?.[0] ?? ''
})

const readingTabCount = computed(() => entry.value?.readings.length ?? 0)

const fromRadical = computed(() => route.query.from === 'radical')

// 单字页主菜单（首页 / 分级 / 部首 / 收藏 / 设置）
const menuOpen = ref(false)
const menuRef = ref<HTMLElement | null>(null)
const menuPanelRef = ref<HTMLElement | null>(null)
const menuButtonRef = ref<HTMLElement | null>(null)
const menuLinks = computed(() => [
  { to: '/', label: '首页', icon: 'home', ariaLabel: '首页' },
  { to: '/level/1', label: '分级', icon: 'levels', ariaLabel: '分级' },
  { to: '/radical', label: '部首', icon: 'radical', ariaLabel: '部首' },
  {
    to: '/saved',
    label: saved.favorites.length ? `收藏（${saved.favorites.length}）` : '收藏',
    icon: 'heart',
    ariaLabel: saved.favorites.length ? `收藏，${saved.favorites.length} 个` : '收藏',
  },
])

function closeMenu(restoreFocus = false): void {
  if (!menuOpen.value) return
  menuOpen.value = false
  if (restoreFocus) {
    nextTick(() => {
      try {
        menuButtonRef.value?.focus({ preventScroll: true })
      } catch {
        /* 忽略 */
      }
    })
  }
}

function toggleMenu(): void {
  if (menuOpen.value) {
    closeMenu(true)
    return
  }
  menuOpen.value = true
  nextTick(() => {
    menuPanelRef.value?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
  })
}

function onMenuKeydown(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.preventDefault()
    ev.stopPropagation()
    closeMenu(true)
  }
}

function onDocumentPointerDown(ev: PointerEvent): void {
  if (menuOpen.value && menuRef.value && !menuRef.value.contains(ev.target as Node)) closeMenu()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
})

const browseList = computed<IndexChar[]>(() => {
  if (!catalog.loaded || !item.value) return []
  if (fromRadical.value) {
    const info = catalog.radicalInfo(item.value.r)
    if (!info) return []
    return charsOfRadical(catalog.chars, item.value.r, info.s)
  }
  return catalog.charsOfLevel(item.value.l)
})

const currentPos = computed(() => browseList.value.findIndex((c) => c.c === item.value?.c))
const prevItem = computed<IndexChar | null>(() => (currentPos.value > 0 ? browseList.value[currentPos.value - 1] : null))
const nextItem = computed<IndexChar | null>(() =>
  currentPos.value >= 0 && currentPos.value < browseList.value.length - 1 ? browseList.value[currentPos.value + 1] : null,
)

function pagerLink(c: IndexChar): string {
  return `/char/${encodeURIComponent(c.c)}?from=${fromRadical.value ? 'radical' : 'level'}`
}

const browseHint = computed(() => {
  if (!item.value) return ''
  if (fromRadical.value) return `部首“${item.value.r}”`
  return levelName(item.value.l)
})

function stopAudio(): void {
  if (audio) {
    // 先摘掉事件，避免清空 src 时触发 error 把按钮误标成“音频不可用”
    audio.onended = null
    audio.onerror = null
    try {
      audio.pause()
      audio.removeAttribute('src')
    } catch {
      /* 忽略 */
    }
    audio = null
  }
  audioPlaying.value = false
}

function playReading(): void {
  if (!audioKey.value || audioError.value) return
  stopAudio()
  try {
    const a = new Audio(syllableAudioUrl(audioKey.value))
    audio = a
    a.onended = () => {
      audioPlaying.value = false
    }
    a.onerror = () => {
      audioPlaying.value = false
      audioError.value = true
      ui.showToast('音频不可用')
    }
    const p = a.play()
    if (p && typeof p.then === 'function') {
      audioPlaying.value = true
      p.then(() => {
        audioPlaying.value = true
      }).catch(() => {
        audioPlaying.value = false
        audioError.value = true
        ui.showToast('音频不可用')
      })
    }
  } catch {
    audioError.value = true
    ui.showToast('音频不可用')
  }
}

function goBack(): void {
  const state = window.history.state as { back?: string | null } | null
  if (state && state.back) router.back()
  else router.push('/')
}

function togglePinyin(): void {
  saved.togglePinyin()
  ui.showToast(saved.pinyinOn ? '已显示拼音' : '已隐藏拼音')
}

function toggleFav(): void {
  if (!item.value) return
  const on = saved.toggleFavorite(item.value.c)
  ui.showToast(on ? `已收藏“${item.value.c}”` : `已取消收藏“${item.value.c}”`)
}

function initReadingFromRoute(): void {
  const wanted = typeof route.query.reading === 'string' ? route.query.reading : ''
  let idx = 0
  if (wanted && entry.value) {
    const found = entry.value.readings.findIndex((r) => r.pinyin === wanted || r.audio === wanted)
    if (found >= 0) idx = found
  }
  activeReadingIndex.value = idx
}

async function loadEntry(): Promise<void> {
  const seq = ++loadSeq
  closeMenu()
  entry.value = null
  entryError.value = ''
  entryErrorDetail.value = ''
  audioError.value = false
  stopAudio()
  const ch = charParam.value
  if (!catalog.loaded || !validChar.value) return
  const base = catalog.find(ch)
  // 索引里标记为未发布（没有正文内容）的字不发请求，直接显示“编写中”
  if (!base || base.h === 0) return
  loadingEntry.value = true
  try {
    const data = await fetchCharEntry(ch)
    if (seq !== loadSeq) return
    entry.value = data
    initReadingFromRoute()
    saved.markViewed(ch)
    saved.addRecent(ch)
    document.title = `${ch}（${displayPinyin.value}）· 汉字小字典`
  } catch (err) {
    if (seq !== loadSeq) return
    if (err instanceof DataError && err.kind === 'offline') {
      entryError.value = 'offline'
      entryErrorDetail.value = '这个字的内容还没有保存到本机，联网后再打开一次就可以离线查看了。'
    } else {
      entryError.value = 'other'
      entryErrorDetail.value = err instanceof DataError ? err.message : '可能是网络不稳定，请稍后再试。'
    }
  } finally {
    if (seq === loadSeq) loadingEntry.value = false
  }
}

watch(
  () => [catalog.loaded, charParam.value] as const,
  () => {
    if (catalog.loaded) loadEntry()
  },
  { immediate: true },
)

function retryEntry(): void {
  clearCharCache(charParam.value)
  loadEntry()
}

function selectReading(index: number): void {
  if (index === activeReadingIndex.value) return
  activeReadingIndex.value = index
  audioError.value = false
  stopAudio()
  stopSpeaking()
}

function onTabKeydown(ev: KeyboardEvent, index: number): void {
  if (!entry.value) return
  const count = entry.value.readings.length
  let next = index
  if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (index + 1) % count
  else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (index - 1 + count) % count
  else if (ev.key === 'Home') next = 0
  else if (ev.key === 'End') next = count - 1
  else return
  ev.preventDefault()
  selectReading(next)
  nextTick(() => {
    document.getElementById(`reading-tab-${next}`)?.focus()
  })
}

// 词语 / 例句朗读
function wordSpeechId(i: number): string {
  return `w:${charParam.value}:${activeReadingIndex.value}:${i}`
}
function sentenceSpeechId(i: number): string {
  return `s:${charParam.value}:${activeReadingIndex.value}:${i}`
}
function isWordSpeaking(i: number): boolean {
  return speechState.speakingId === wordSpeechId(i)
}
function isSentenceSpeaking(i: number): boolean {
  return speechState.speakingId === sentenceSpeechId(i)
}
function speakWord(i: number, text: string): void {
  const id = wordSpeechId(i)
  if (speechState.speakingId === id) {
    stopSpeaking()
    return
  }
  speakText(id, text)
}
function speakSentence(i: number, text: string): void {
  const id = sentenceSpeechId(i)
  if (speechState.speakingId === id) {
    stopSpeaking()
    return
  }
  speakText(id, text)
}

// 内容反馈链接
const feedbackSubject = computed(() => `内容反馈：${charParam.value}（${displayPinyin.value}）`)
const feedbackBody = computed(() =>
  [
    `汉字：${charParam.value}`,
    `读音：${displayPinyin.value || '（暂无）'}`,
    `页面：${typeof location !== 'undefined' ? location.href : ''}`,
    '问题描述：',
    '',
  ].join('\n'),
)
const mailtoHref = computed(() => `mailto:hanzi-dict@example.com?subject=${encodeURIComponent(feedbackSubject.value)}&body=${encodeURIComponent(feedbackBody.value)}`)
const issueHref = computed(
  () =>
    `https://github.com/hanzi-dict/hanzi-dict/issues/new?title=${encodeURIComponent(feedbackSubject.value)}&body=${encodeURIComponent(feedbackBody.value)}`,
)

onBeforeUnmount(() => {
  loadSeq++
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  stopAudio()
  stopSpeaking()
})
</script>

<template>
  <div class="char-page-wrap">
    <header class="char-topbar">
      <div class="char-topbar__inner">
        <button type="button" class="icon-btn" aria-label="返回上一页" @click="goBack">
          <AppIcon name="back" />
        </button>
        <div class="char-topbar__title">
          <span class="char-topbar__char" aria-hidden="true">{{ validChar ? charParam : '字' }}</span>
          <span class="char-topbar__py">{{ topbarPinyin }}</span>
        </div>
        <button
          type="button"
          class="btn btn-sm topbar-toggle"
          :class="saved.pinyinOn ? 'btn-soft' : 'btn-ghost'"
          :aria-pressed="saved.pinyinOn"
          :aria-label="saved.pinyinOn ? '隐藏拼音注音' : '显示拼音注音'"
          @click="togglePinyin"
        >
          注音
        </button>
        <button
          v-if="item"
          type="button"
          class="btn btn-sm topbar-fav"
          :class="isFav ? 'btn-soft' : 'btn-ghost'"
          :aria-pressed="isFav"
          :aria-label="isFav ? `已收藏“${item.c}”，点击取消收藏` : `收藏“${item.c}”`"
          @click="toggleFav"
        >
          <AppIcon :name="isFav ? 'heart-filled' : 'heart'" :size="18" />
          <span class="topbar-fav__text">{{ isFav ? '已收藏' : '收藏' }}</span>
        </button>
        <div ref="menuRef" class="char-menu">
          <button
            ref="menuButtonRef"
            type="button"
            class="btn btn-sm btn-ghost char-menu__trigger"
            :aria-expanded="menuOpen"
            aria-haspopup="menu"
            aria-label="打开主菜单"
            @click="toggleMenu"
          >
            <AppIcon name="menu" :size="20" />
            <span class="char-menu__label">菜单</span>
          </button>
          <div
            v-if="menuOpen"
            ref="menuPanelRef"
            class="char-menu__panel"
            role="menu"
            aria-label="主菜单"
            @keydown="onMenuKeydown"
          >
            <router-link
              v-for="link in menuLinks"
              :key="link.to"
              :to="link.to"
              role="menuitem"
              class="char-menu__item"
              :aria-label="link.ariaLabel"
              @click="closeMenu()"
            >
              <AppIcon :name="link.icon" :size="18" />
              <span>{{ link.label }}</span>
            </router-link>
            <button
              type="button"
              role="menuitem"
              class="char-menu__item"
              aria-label="打开设置"
              @click="ui.openSettings(); closeMenu()"
            >
              <AppIcon name="settings" :size="18" />
              <span>设置</span>
            </button>
          </div>
        </div>
      </div>
    </header>

    <div class="char-page">
      <!-- 目录加载失败 -->
      <ErrorCard v-if="catalog.error" :desc="catalog.errorDetail" @retry="catalog.load(true)" />

      <!-- 目录加载中 -->
      <div v-else-if="!catalog.loaded" aria-label="正在加载单字" role="status">
        <div class="skeleton" style="height: 210px; border-radius: 24px"></div>
        <div class="skeleton" style="height: 56px; width: 60%; margin-top: 20px"></div>
        <div class="skeleton" style="height: 260px; margin-top: 18px; border-radius: 18px"></div>
      </div>

      <!-- 不是合法汉字或不在 3500 字表 -->
      <EmptyCard
        v-else-if="!item"
        icon="search"
        :title="validChar ? `没有找到“${charParam}”` : '没有找到这个字'"
        :desc="validChar ? '这个字不在 3500 字表内。检查一下有没有写错，或者回首页重新查字。' : '网址里的汉字格式不对，回首页重新查一个字吧。'"
      >
        <router-link class="btn btn-primary" to="/">回首页查字</router-link>
        <router-link class="btn btn-ghost" to="/radical">按部首查字</router-link>
      </EmptyCard>

      <template v-else>
        <!-- 大字区 -->
        <section class="char-hero" :class="`lv-${item.l}`" aria-label="基本信息">
          <div class="char-hero__glyph-wrap">
            <div class="char-hero__glyph" aria-hidden="true">{{ item.c }}</div>
            <h1 class="sr-only">{{ item.c }}，{{ displayPinyin }}</h1>
          </div>
          <div class="char-hero__info">
            <div class="char-hero__pinyin-row">
              <span class="char-hero__pinyin">{{ displayPinyin || '暂无读音' }}</span>
              <button
                v-if="audioKey"
                type="button"
                class="btn btn-primary"
                :disabled="audioError"
                :aria-label="audioError ? '音频不可用' : audioPlaying ? `正在朗读“${item.c}”的读音 ${displayPinyin}，点击重新播放` : `朗读“${item.c}”的读音 ${displayPinyin}`"
                @click="playReading"
              >
                <AppIcon name="speaker" :size="20" />
                {{ audioError ? '音频不可用' : audioPlaying ? '正在朗读' : '朗读' }}
              </button>
            </div>
            <div class="char-hero__tags">
              <router-link :to="`/level/${item.l}`" class="tag-link" :aria-label="`${levelLabel(item.l)}，查看这一级的字`">
                <span class="badge badge--level">
                  {{ levelLabel(item.l) }}
                  <AppIcon name="chevron-right" :size="14" />
                </span>
              </router-link>
              <router-link :to="`/radical/${encodeURIComponent(item.r)}`" class="tag-link" :aria-label="`部首 ${item.r}，查看同部首的字`">
                <span class="badge">
                  部首 {{ item.r }}
                  <AppIcon name="chevron-right" :size="14" />
                </span>
              </router-link>
              <router-link
                v-if="entry?.phonetic && catalog.find(entry.phonetic)"
                :to="`/char/${encodeURIComponent(entry.phonetic)}`"
                class="tag-link"
                :aria-label="`声旁 ${entry.phonetic}，查看这个字`"
              >
                <span class="badge" :title="`形声字，读音与“${entry.phonetic}”相近`">
                  声旁 {{ entry.phonetic }}
                  <AppIcon name="chevron-right" :size="14" />
                </span>
              </router-link>
              <span v-else-if="entry?.phonetic" class="badge" :title="`形声字，读音与“${entry.phonetic}”相近`">声旁 {{ entry.phonetic }}</span>
              <span class="badge">{{ item.s }} 画</span>
              <span v-if="entry" class="badge">{{ entry.autoGenerated ? '自动生成' : '已收录' }}</span>
              <span v-else-if="!loadingEntry && !entryError" class="badge">编写中</span>
            </div>
            <p v-if="entry?.reviewedAt" class="char-hero__reviewed">
              {{ entry.autoGenerated ? '内容自动生成，未经人工审核' : '内容已审核' }} · 更新于 {{ formatDate(entry.reviewedAt) }}
            </p>
          </div>
        </section>

        <!-- 内容加载中 -->
        <div v-if="loadingEntry" aria-label="正在加载单字内容" role="status" style="margin-top: 22px">
          <div class="skeleton" style="height: 48px; width: 180px"></div>
          <div class="skeleton" style="height: 150px; margin-top: 16px; border-radius: 18px"></div>
          <div class="skeleton" style="height: 260px; margin-top: 18px; border-radius: 18px"></div>
        </div>

        <!-- 离线未缓存 / 加载失败 -->
        <div v-else-if="entryError" class="char-section">
          <ErrorCard
            v-if="entryError === 'offline'"
            title="此字尚未缓存，联网后可查看"
            :desc="entryErrorDetail"
            retry-label="重新加载"
            @retry="retryEntry"
          >
            <template #actions>
              <router-link class="btn btn-ghost" to="/saved?tab=cache">查看已缓存字列表</router-link>
            </template>
          </ErrorCard>
          <ErrorCard v-else title="加载失败，请刷新重试" :desc="entryErrorDetail" @retry="retryEntry" />
        </div>

        <!-- 占位：内容编写中 -->
        <template v-else-if="!entry">
          <div class="char-section">
            <div class="notice-card" role="note">
              <AppIcon name="info" />
              <div>
                <strong>这个字的内容正在编写中</strong>
                目前可以查看它的读音、部首和笔画。释义、词语和例句经过人工审核后会出现在这里。
                想先认识它？可以看看同部首或同一级的其他字。
              </div>
            </div>
          </div>
          <div class="char-section" style="display: flex; flex-wrap: wrap; gap: 10px">
            <router-link class="btn btn-soft" :to="`/radical/${encodeURIComponent(item.r)}`">看部首“{{ item.r }}”的字</router-link>
            <router-link class="btn btn-ghost" :to="`/level/${item.l}`">看{{ levelLabel(item.l) }}的字</router-link>
          </div>
        </template>

        <!-- 已发布内容 -->
        <template v-else>
          <div v-if="entry.autoGenerated" class="char-section">
            <div class="notice-card" role="note">
              <AppIcon name="info" />
              <div>
                <strong>本字内容由程序自动生成</strong>
                释义、词语和例句参考开源词典与真实语料整理，未经人工审核，可能有误；如有发现，欢迎通过下方链接反馈。
              </div>
            </div>
          </div>

          <!-- 读音切换 -->
          <div
            v-if="readingTabCount > 1"
            class="reading-tabs"
            role="tablist"
            aria-label="读音切换"
          >
            <button
              v-for="(r, i) in entry.readings"
              :id="`reading-tab-${i}`"
              :key="r.pinyin"
              type="button"
              role="tab"
              class="reading-tab"
              :aria-selected="i === activeReadingIndex"
              :tabindex="i === activeReadingIndex ? 0 : -1"
              aria-controls="reading-panel"
              @click="selectReading(i)"
              @keydown="onTabKeydown($event, i)"
            >
              {{ r.pinyin }}
            </button>
          </div>
          <p v-if="readingTabCount > 1" class="sr-only" role="status" aria-live="polite">
            当前读音：{{ activeReading?.pinyin }}
          </p>

          <div
            v-if="activeReading"
            id="reading-panel"
            :role="readingTabCount > 1 ? 'tabpanel' : undefined"
            :aria-labelledby="readingTabCount > 1 ? `reading-tab-${activeReadingIndex}` : undefined"
            :tabindex="readingTabCount > 1 ? 0 : undefined"
            class="reading-panel"
          >
            <figure v-if="entry.image" class="char-figure">
              <img :src="item.c ? `img/${entry.image.file}` : ''" :alt="`${item.c}的配图`" loading="lazy" />
              <figcaption>
                作者：{{ entry.image.author }} · 授权：{{ entry.image.license }} ·
                <a :href="entry.image.url" target="_blank" rel="noopener noreferrer">来源</a>
              </figcaption>
            </figure>

            <section class="char-section" aria-labelledby="sec-meaning">
              <h2 id="sec-meaning" class="char-section__title">释义</h2>
              <div class="card card--pad-lg">
                <ol class="meaning-list">
                  <li v-for="(m, i) in activeReading.meanings" :key="i">
                    <span class="meaning-list__num" aria-hidden="true">{{ i + 1 }}</span>
                    <HanziText :item="m" />
                  </li>
                </ol>
              </div>
            </section>

            <section class="char-section" aria-labelledby="sec-stroke">
              <h2 id="sec-stroke" class="char-section__title">
                笔顺
                <span class="char-section__hint">共 {{ entry.strokes }} 画</span>
              </h2>
              <StrokeOrder :key="entry.char" :char="entry.char" :strokes="entry.strokes" />
            </section>

            <section class="char-section" aria-labelledby="sec-words">
              <h2 id="sec-words" class="char-section__title">
                词语
                <span class="char-section__hint">点字可查，点“朗读”可听</span>
              </h2>
              <div class="card card--pad-lg">
                <ul class="word-list">
                  <li v-for="(w, i) in activeReading.words" :key="i" class="word-row">
                    <HanziText class="word-row__text" :item="w" />
                    <button
                      v-if="canSpeak()"
                      type="button"
                      class="word-row__speak"
                      :class="{ 'is-speaking': isWordSpeaking(i) }"
                      :aria-label="isWordSpeaking(i) ? `正在读词语：${w.t}，点击停止` : `朗读词语：${w.t}`"
                      @click="speakWord(i, w.t)"
                    >
                      <AppIcon name="speaker" :size="16" />
                      {{ isWordSpeaking(i) ? '正在读' : '朗读' }}
                    </button>
                  </li>
                </ul>
              </div>
            </section>

            <section class="char-section" aria-labelledby="sec-sentences">
              <h2 id="sec-sentences" class="char-section__title">
                例句
                <span class="char-section__hint">点字可查，点“朗读”可听</span>
              </h2>
              <div class="card card--pad-lg">
                <ul class="sentence-list">
                  <li v-for="(s, i) in activeReading.sentences" :key="i" class="sentence-row">
                    <HanziText class="sentence-row__text" :item="s" />
                    <button
                      v-if="canSpeak()"
                      type="button"
                      class="sentence-row__speak"
                      :class="{ 'is-speaking': isSentenceSpeaking(i) }"
                      :aria-label="isSentenceSpeaking(i) ? `正在读例句：${s.t}，点击停止` : `朗读例句：${s.t}`"
                      @click="speakSentence(i, s.t)"
                    >
                      <AppIcon name="speaker" :size="16" />
                      {{ isSentenceSpeaking(i) ? '正在读' : '朗读' }}
                    </button>
                  </li>
                </ul>
                <SpeechNote />
              </div>
            </section>
          </div>

          <div class="feedback-row">
            <span>内容有误？</span>
            <a :href="mailtoHref" rel="noopener">邮件反馈</a>
            <a :href="issueHref" target="_blank" rel="noopener noreferrer">在线提交问题<span class="sr-only">（在新窗口打开）</span></a>
          </div>
        </template>

        <!-- 上一个 / 下一个 -->
        <nav v-if="prevItem || nextItem" class="pager" aria-label="按当前浏览列表切换">
          <router-link v-if="prevItem" :to="pagerLink(prevItem)" class="pager__link">
            <AppIcon name="arrow-left" :size="20" />
            <span>
              <span class="pager__label">上一个 · {{ browseHint }}</span>
              <span class="pager__char">{{ prevItem.c }} · {{ prevItem.p.join(' / ') }}</span>
            </span>
          </router-link>
          <span v-else></span>
          <router-link
            v-if="nextItem"
            :to="pagerLink(nextItem)"
            class="pager__link pager__link--next"
          >
            <span>
              <span class="pager__label">下一个 · {{ browseHint }}</span>
              <span class="pager__char">{{ nextItem.c }} · {{ nextItem.p.join(' / ') }}</span>
            </span>
            <AppIcon name="arrow-right" :size="20" />
          </router-link>
        </nav>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useCatalogStore } from '../stores/catalog'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'
import { levelLabel } from '../lib/labels'
import type { IndexChar } from '../lib/data'
import CharTile from '../components/CharTile.vue'
import EmptyCard from '../components/EmptyCard.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import AppIcon from '../components/AppIcon.vue'

type Tab = 'favorites' | 'recent' | 'viewed' | 'cache'
type ConfirmKind = 'favorites' | 'recent' | 'viewed' | null

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'favorites', label: '收藏', icon: 'heart' },
  { id: 'recent', label: '最近查过', icon: 'clock' },
  { id: 'viewed', label: '已查看', icon: 'check' },
  { id: 'cache', label: '离线缓存', icon: 'offline' },
]

const route = useRoute()
const router = useRouter()
const catalog = useCatalogStore()
const saved = useSavedStore()
const ui = useUiStore()

function tabFromQuery(): Tab {
  const q = route.query.tab
  return q === 'recent' || q === 'viewed' || q === 'cache' ? q : 'favorites'
}

const tab = ref<Tab>(tabFromQuery())
const confirmKind = ref<ConfirmKind>(null)

watch(
  () => route.query.tab,
  () => {
    tab.value = tabFromQuery()
  },
)

watch(tab, (val) => {
  const current = typeof route.query.tab === 'string' ? route.query.tab : ''
  if (val === 'favorites') {
    if (current) router.replace({ path: '/saved' })
  } else if (current !== val) {
    router.replace({ path: '/saved', query: { tab: val } })
  }
})

function selectTab(next: Tab): void {
  tab.value = next
}

function onTabKeydown(ev: KeyboardEvent, index: number): void {
  let next = index
  if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (index + 1) % TABS.length
  else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (index - 1 + TABS.length) % TABS.length
  else if (ev.key === 'Home') next = 0
  else if (ev.key === 'End') next = TABS.length - 1
  else return
  ev.preventDefault()
  const target = TABS[next]
  tab.value = target.id
  requestAnimationFrame(() => {
    document.getElementById(`saved-tab-${target.id}`)?.focus()
  })
}

interface SavedRow {
  c: string
  at: number
  item: IndexChar | undefined
}

const favoriteRows = computed<SavedRow[]>(() =>
  saved.favorites.map((f) => ({ c: f.c, at: f.at, item: catalog.find(f.c) })),
)
const recentRows = computed<SavedRow[]>(() =>
  saved.recent.map((r) => ({ c: r.c, at: r.at, item: catalog.find(r.c) })),
)
const viewedRows = computed<SavedRow[]>(() =>
  [...saved.viewed].reverse().map((c) => ({ c, at: 0, item: catalog.find(c) })),
)

const viewedPercent = computed(() => {
  const total = catalog.chars.length || 3500
  return Math.min(100, Math.round((saved.viewed.length / total) * 100))
})

// 离线缓存：读取浏览器 Cache Storage 里已经缓存过的单字数据
const cachedChars = ref<string[]>([])
const cacheChecked = ref(false)
const cacheSupported = ref(false)

async function loadCachedChars(): Promise<void> {
  cacheChecked.value = false
  if (typeof caches === 'undefined') {
    cacheSupported.value = false
    cacheChecked.value = true
    return
  }
  cacheSupported.value = true
  try {
    if (typeof caches.has === 'function' && !(await caches.has('hz-chars'))) {
      cachedChars.value = []
    } else {
      const cache = await caches.open('hz-chars')
      const reqs = await cache.keys()
      const chars: string[] = []
      for (const req of reqs) {
        const m = /\/data\/chars\/([0-9a-f]+)\.json(?:$|[?#])/i.exec(req.url)
        if (!m) continue
        try {
          const ch = String.fromCodePoint(parseInt(m[1], 16))
          if (!chars.includes(ch)) chars.push(ch)
        } catch {
          /* 忽略无法解析的地址 */
        }
      }
      cachedChars.value = chars
    }
  } catch {
    cachedChars.value = []
  }
  cacheChecked.value = true
}

const cachedItems = computed<IndexChar[]>(() => {
  const order: Record<string, number> = { '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, ext: 7 }
  return cachedChars.value
    .map((c) => catalog.find(c))
    .filter((x): x is IndexChar => !!x)
    .sort((a, b) => (order[a.l] ?? 9) - (order[b.l] ?? 9) || a.o - b.o || a.s - b.s)
})

function removeFavorite(ch: string): void {
  saved.removeFavorite(ch)
  ui.showToast(`已取消收藏“${ch}”`)
}

function removeRecent(ch: string): void {
  saved.removeRecent(ch)
  ui.showToast(`已从最近查过中删除“${ch}”`)
}

const confirmTitle = computed(() => {
  if (confirmKind.value === 'favorites') return '清空全部收藏？'
  if (confirmKind.value === 'recent') return '清空最近查过？'
  return '清除查看记录？'
})
const confirmMessage = computed(() => {
  if (confirmKind.value === 'favorites') return `将取消收藏全部 ${saved.favorites.length} 个字，最近查过和查看记录不受影响。`
  if (confirmKind.value === 'recent') return '将清空最近查过的字，收藏和查看记录不受影响。'
  return `将清除 ${saved.viewed.length} 个字的查看记录，各级进度和“只看未查看”会重新计算，收藏不受影响。`
})
const confirmText = computed(() => (confirmKind.value === 'viewed' ? '清除记录' : '清空'))

function doConfirm(): void {
  const kind = confirmKind.value
  confirmKind.value = null
  if (kind === 'favorites') {
    saved.clearFavorites()
    ui.showToast('已清空收藏')
  } else if (kind === 'recent') {
    saved.clearRecent()
    ui.showToast('已清空最近查过')
  } else if (kind === 'viewed') {
    saved.clearViewed()
    ui.showToast('已清除查看记录')
  }
}

watch(tab, (val) => {
  if (val === 'cache') loadCachedChars()
})

onMounted(() => {
  catalog.load()
  if (tab.value === 'cache') loadCachedChars()
  document.title = '收藏与记录 · 汉字小字典'
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">收藏与记录</h1>
      <p class="page-sub">收藏、最近查过和查看记录只保存在这台设备的浏览器里，不会上传。</p>
    </div>

    <p v-if="!saved.storageAvailable" class="storage-warning" role="status">
      <AppIcon name="warning" :size="18" />
      <span>此浏览器不支持保存，收藏、最近查过和查看记录仅在本次打开期间有效，关闭页面后会丢失。</span>
    </p>

    <div class="saved-tabs" role="tablist" aria-label="收藏与记录分类">
      <button
        v-for="(t, i) in TABS"
        :id="`saved-tab-${t.id}`"
        :key="t.id"
        type="button"
        role="tab"
        class="saved-tab"
        :aria-selected="tab === t.id"
        :tabindex="tab === t.id ? 0 : -1"
        aria-controls="saved-panel"
        @click="selectTab(t.id)"
        @keydown="onTabKeydown($event, i)"
      >
        <AppIcon :name="t.icon" :size="18" />
        {{ t.label }}
        <span v-if="t.id === 'favorites'" class="saved-tab__count">{{ saved.favorites.length }}</span>
        <span v-else-if="t.id === 'recent'" class="saved-tab__count">{{ saved.recent.length }}</span>
        <span v-else-if="t.id === 'viewed'" class="saved-tab__count">{{ saved.viewed.length }}</span>
      </button>
    </div>

    <div id="saved-panel" role="tabpanel" :aria-labelledby="`saved-tab-${tab}`" tabindex="0" class="saved-panel">
      <!-- 收藏 -->
      <template v-if="tab === 'favorites'">
        <template v-if="favoriteRows.length">
          <div class="filter-row" style="margin-top: 0">
            <p class="result-count">共 <strong>{{ favoriteRows.length }}</strong> 个收藏，最新收藏的排在前面</p>
            <button type="button" class="btn btn-danger btn-sm" @click="confirmKind = 'favorites'">
              <AppIcon name="trash" :size="16" />
              清空收藏
            </button>
          </div>
          <ul class="saved-grid" aria-label="收藏的汉字">
            <li v-for="row in favoriteRows" :key="row.c" class="saved-item" :class="row.item ? `lv-${row.item.l}` : ''">
              <router-link :to="`/char/${encodeURIComponent(row.c)}`" class="saved-item__link">
                <span class="saved-item__glyph">{{ row.c }}</span>
                <span class="saved-item__body">
                  <span class="saved-item__py">{{ row.item ? row.item.p.join(' / ') : '读音加载中…' }}</span>
                  <span class="saved-item__meta">
                    <template v-if="row.item">
                      <span class="badge badge--level">{{ levelLabel(row.item.l) }}</span>
                      <span class="badge">部首 {{ row.item.r }}</span>
                      <span class="badge">{{ row.item.s }} 画</span>
                      <span v-if="!row.item.h" class="badge">编写中</span>
                    </template>
                    <span v-else-if="catalog.loaded">不在 3500 字表内</span>
                  </span>
                </span>
              </router-link>
              <button
                type="button"
                class="icon-btn saved-item__remove"
                :aria-label="`取消收藏“${row.c}”`"
                @click="removeFavorite(row.c)"
              >
                <AppIcon name="heart-filled" />
              </button>
            </li>
          </ul>
        </template>
        <EmptyCard v-else icon="heart" title="还没有收藏，去查一个字吧" desc="在单字页点“收藏”，或者在字卡、字块上右键或长按，就能把常用字收进这里。">
          <router-link class="btn btn-primary" to="/">去首页查字</router-link>
          <router-link class="btn btn-ghost" to="/level/1">按级别逛一逛</router-link>
        </EmptyCard>
      </template>

      <!-- 最近查过 -->
      <template v-else-if="tab === 'recent'">
        <template v-if="recentRows.length">
          <div class="filter-row" style="margin-top: 0">
            <p class="result-count">最近查过 <strong>{{ recentRows.length }}</strong> 个字，最多保留 10 个</p>
            <button type="button" class="btn btn-danger btn-sm" @click="confirmKind = 'recent'">
              <AppIcon name="trash" :size="16" />
              清空记录
            </button>
          </div>
          <ul class="saved-grid" aria-label="最近查过的汉字">
            <li v-for="row in recentRows" :key="row.c" class="saved-item" :class="row.item ? `lv-${row.item.l}` : ''">
              <router-link :to="`/char/${encodeURIComponent(row.c)}`" class="saved-item__link">
                <span class="saved-item__glyph">{{ row.c }}</span>
                <span class="saved-item__body">
                  <span class="saved-item__py">{{ row.item ? row.item.p.join(' / ') : '读音加载中…' }}</span>
                  <span class="saved-item__meta">
                    <template v-if="row.item">
                      <span class="badge badge--level">{{ levelLabel(row.item.l) }}</span>
                      <span class="badge">部首 {{ row.item.r }}</span>
                      <span class="badge">{{ row.item.s }} 画</span>
                    </template>
                  </span>
                </span>
              </router-link>
              <button
                type="button"
                class="icon-btn saved-item__remove"
                :aria-label="`从最近查过中删除“${row.c}”`"
                @click="removeRecent(row.c)"
              >
                <AppIcon name="close" :size="18" />
              </button>
            </li>
          </ul>
        </template>
        <EmptyCard v-else icon="clock" title="还没有最近查过的字" desc="打开任意一个单字页后，这里会按时间倒序保留最近 10 个字，方便接着看。">
          <router-link class="btn btn-primary" to="/">去首页查字</router-link>
        </EmptyCard>
      </template>

      <!-- 已查看 -->
      <template v-else-if="tab === 'viewed'">
        <div class="card card--pad-lg" style="margin-bottom: 14px">
          <div class="viewed-summary">
            <div>
              <p class="viewed-summary__num">{{ saved.viewed.length }} <span style="font-size: 17px; color: var(--muted); font-weight: 600">/ {{ catalog.chars.length || 3500 }} 字</span></p>
              <p style="color: var(--muted); font-size: 15px; margin-top: 2px">已查看的字会显示绿色对勾，并计入各级学习进度。</p>
            </div>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              :disabled="saved.viewed.length === 0"
              @click="confirmKind = 'viewed'"
            >
              <AppIcon name="trash" :size="16" />
              清除查看记录
            </button>
          </div>
          <div class="progress" style="margin-top: 12px" role="progressbar" :aria-valuenow="viewedPercent" aria-valuemin="0" aria-valuemax="100" :aria-label="`总进度 ${viewedPercent}%`">
            <div class="progress__bar" :style="{ width: viewedPercent + '%' }"></div>
          </div>
        </div>

        <template v-if="viewedRows.length">
          <p class="result-count" style="margin-bottom: 10px">最近查看的排在前面</p>
          <ul class="saved-grid" aria-label="已查看的汉字">
            <li v-for="row in viewedRows" :key="row.c" class="saved-item" :class="row.item ? `lv-${row.item.l}` : ''">
              <router-link :to="`/char/${encodeURIComponent(row.c)}`" class="saved-item__link">
                <span class="saved-item__glyph">{{ row.c }}</span>
                <span class="saved-item__body">
                  <span class="saved-item__py">{{ row.item ? row.item.p.join(' / ') : '读音加载中…' }}</span>
                  <span class="saved-item__meta">
                    <template v-if="row.item">
                      <span class="badge badge--level">{{ levelLabel(row.item.l) }}</span>
                      <span class="badge">部首 {{ row.item.r }}</span>
                      <span class="badge">{{ row.item.s }} 画</span>
                    </template>
                  </span>
                </span>
              </router-link>
            </li>
          </ul>
        </template>
        <EmptyCard v-else icon="check" title="还没有查看过的字" desc="打开任意一个单字页就会自动记入已查看，可以按级别查看学习进度，也能筛选“只看未查看”。">
          <router-link class="btn btn-primary" to="/level/1">从 1 级开始</router-link>
        </EmptyCard>
      </template>

      <!-- 离线缓存 -->
      <template v-else>
        <div class="cache-note card">
          <AppIcon name="offline" :size="20" />
          <p>
            联网时打开过的单字页会自动保存到本机，之后断网也能查看这个字的释义、笔顺和读音。
            下面的列表来自本机缓存；清除浏览器站点数据或卸载应用后需要重新联网打开。
          </p>
        </div>

        <div v-if="!cacheChecked" class="skeleton" style="height: 120px; margin-top: 14px" aria-label="正在读取本机缓存"></div>

        <template v-else>
          <p v-if="!cacheSupported" class="card" style="margin-top: 14px; color: var(--muted); font-size: 16px">
            这个浏览器不支持读取本机缓存列表。已收录完整内容的汉字如下，联网打开过一次后就能离线查看：
          </p>

          <template v-if="cachedItems.length">
            <h2 class="tile-section__title" style="margin-top: 18px">
              已缓存到本机
              <span class="tile-section__count">{{ cachedItems.length }} 字</span>
            </h2>
            <ul class="tile-grid">
              <li v-for="item in cachedItems" :key="item.c">
                <CharTile :item="item" :to="`/char/${encodeURIComponent(item.c)}`" />
              </li>
            </ul>
          </template>
          <EmptyCard
            v-else-if="cacheSupported"
            icon="offline"
            title="本机还没有缓存单字"
            :desc="`联网打开任意一个已收录完整内容的单字页后，它就会出现在这里。目前共有 ${catalog.published.length} 个字可以离线查看。`"
          >
            <router-link class="btn btn-primary" to="/level/1">去打开一个字</router-link>
          </EmptyCard>

          <template v-if="!cacheSupported">
            <ul class="tile-grid" style="margin-top: 12px">
              <li v-for="item in catalog.published" :key="item.c">
                <CharTile :item="item" :to="`/char/${encodeURIComponent(item.c)}`" />
              </li>
            </ul>
          </template>
        </template>
      </template>
    </div>

    <ConfirmDialog
      :open="confirmKind !== null"
      :title="confirmTitle"
      :message="confirmMessage"
      :confirm-text="confirmText"
      danger
      @confirm="doConfirm"
      @cancel="confirmKind = null"
    />
  </div>
</template>

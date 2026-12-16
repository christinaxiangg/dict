<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useCatalogStore } from '../stores/catalog'
import { useSavedStore } from '../stores/saved'
import { useUiStore } from '../stores/ui'
import { LEVEL_DESCRIPTIONS, LEVEL_ORDER, levelLabel, levelName } from '../lib/labels'
import type { Level } from '../lib/data'
import SearchBox from '../components/SearchBox.vue'
import AppIcon from '../components/AppIcon.vue'
import ErrorCard from '../components/ErrorCard.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'

const catalog = useCatalogStore()
const saved = useSavedStore()
const ui = useUiStore()

const query = ref('')
const showClearRecent = ref(false)

onMounted(() => {
  catalog.load()
})

function onSearchSubmit(): void {
  saved.dismissGuide()
}

const levelCards = computed(() => {
  return LEVEL_ORDER.map((level: Level) => {
    const list = catalog.charsOfLevel(level)
    const viewed = saved.viewedCountIn(list.map((c) => c.c))
    return {
      level,
      label: levelLabel(level),
      name: levelName(level),
      desc: LEVEL_DESCRIPTIONS[level],
      total: list.length,
      viewed,
      percent: list.length ? Math.round((viewed / list.length) * 100) : 0,
    }
  })
})

const topRadicals = computed(() => {
  const list = catalog.radicals?.top20 ?? []
  return list
    .map((r) => catalog.radicalInfo(r) ?? { r, s: 0, c: catalog.charsOfRadical(r).length })
    .filter((x) => catalog.charsOfRadical(x.r).length > 0)
})

const today = computed(() => {
  const published = catalog.published
  if (!published.length) return null
  const now = new Date()
  const seed = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate()
  return published[seed % published.length]
})

const recentItems = computed(() =>
  saved.recent
    .map((r) => ({ item: catalog.find(r.c), at: r.at }))
    .filter((x): x is { item: NonNullable<ReturnType<typeof catalog.find>>; at: number } => !!x.item),
)

function removeRecent(ch: string): void {
  saved.removeRecent(ch)
  ui.showToast(`已从最近查过中删除“${ch}”`)
}

function clearRecent(): void {
  saved.clearRecent()
  showClearRecent.value = false
  ui.showToast('已清空最近查过')
}
</script>

<template>
  <div class="page home">
    <section class="hero" aria-labelledby="home-title">
      <h1 id="home-title" class="hero__title">查一个字，<em>听一听，写一写</em></h1>
      <p class="hero__sub">纯中文、免费、手机优先的常用汉字字典，收录 3500 个一级字表汉字。</p>
      <SearchBox v-model="query" :show-suggestions="true" :autofocus="true" @submit="onSearchSubmit" />
      <div class="search-tips">
        <span>试试：</span>
        <router-link class="chip-btn" to="/search?q=hao">hao</router-link>
        <router-link class="chip-btn" to="/search?q=h%C7%8Eo">hǎo</router-link>
        <router-link class="chip-btn" to="/search?q=hao3">hao3</router-link>
        <router-link class="chip-btn" to="/search?q=%E5%BD%AB">部首 彳</router-link>
      </div>
      <div v-if="!saved.guideDismissed" class="guide-card">
        <span>第一次来？输入汉字或拼音，比如“行”或“xing”，就能查字、听读音、看笔顺。</span>
        <button type="button" class="btn btn-ghost btn-sm" @click="saved.dismissGuide()">知道了</button>
      </div>
    </section>

    <ErrorCard
      v-if="catalog.error"
      class="section"
      :desc="catalog.errorDetail"
      @retry="catalog.load(true)"
    />

    <template v-else>
      <section v-if="!catalog.loaded" class="section" aria-label="正在加载字表">
        <div class="skeleton" style="height: 26px; width: 160px; margin-bottom: 12px"></div>
        <div class="level-grid">
          <div v-for="n in 4" :key="n" class="skeleton" style="height: 112px"></div>
        </div>
      </section>

      <template v-else>
        <section v-if="today" class="section" aria-labelledby="today-title">
          <div class="section__head">
            <h2 id="today-title" class="section__title">今日一字</h2>
            <span class="section__more" aria-hidden="true">每天换一个字</span>
          </div>
          <router-link :to="`/char/${encodeURIComponent(today.c)}`" class="card today-card">
            <span class="today-card__char" aria-hidden="true">{{ today.c }}</span>
            <span class="today-card__body">
              <span class="today-card__label">今天认识它</span>
              <span class="today-card__pinyin" style="display: block">{{ today.p.join(' / ') }}</span>
              <span class="today-card__text">
                {{ levelLabel(today.l) }} · 部首 {{ today.r }} · {{ today.s }} 画 ·
                {{ today.h ? '已收录释义、词语和例句' : '内容编写中，先看基本信息' }}
              </span>
            </span>
          </router-link>
        </section>

        <section class="section" aria-labelledby="levels-title">
          <div class="section__head">
            <h2 id="levels-title" class="section__title">按级别学</h2>
            <router-link class="section__more" to="/level/1">从 1 级开始</router-link>
          </div>
          <div class="level-grid">
            <router-link
              v-for="lv in levelCards"
              :key="lv.level"
              :to="`/level/${lv.level}`"
              class="level-card"
              :class="`lv-${lv.level}`"
            >
              <span class="level-card__title">
                <span>{{ lv.label }}</span>
                <span class="level-card__total">共 {{ lv.total }} 字</span>
              </span>
              <span class="level-card__progress-text">已学 {{ lv.viewed }} / {{ lv.total }}</span>
              <span class="progress" aria-hidden="true">
                <span class="progress__bar" :style="{ width: lv.percent + '%' }"></span>
              </span>
            </router-link>
          </div>
        </section>

        <section v-if="catalog.radicals" class="section" aria-labelledby="radicals-title">
          <div class="section__head">
            <h2 id="radicals-title" class="section__title">常用部首</h2>
            <router-link class="section__more" to="/radical">全部 {{ catalog.radicals.totalRadicals }} 个部首</router-link>
          </div>
          <div class="radical-chips">
            <router-link
              v-for="r in topRadicals"
              :key="r.r"
              :to="`/radical/${encodeURIComponent(r.r)}`"
              class="radical-chip"
              :aria-label="`部首“${r.r}”，${r.c} 个字`"
            >
              <span aria-hidden="true">{{ r.r }}</span>
              <span class="radical-chip__count" aria-hidden="true" :data-count="r.c"></span>
            </router-link>
          </div>
        </section>
        <section v-else-if="catalog.radicalsError" class="section">
          <ErrorCard title="部首数据加载失败" :desc="catalog.radicalsError" @retry="catalog.loadRadicals(true)" />
        </section>
      </template>

      <section class="section" aria-labelledby="recent-title">
        <div class="section__head">
          <h2 id="recent-title" class="section__title">最近查过</h2>
          <button
            v-if="recentItems.length"
            type="button"
            class="btn btn-ghost btn-sm"
            @click="showClearRecent = true"
          >
            <AppIcon name="trash" :size="16" />
            清空
          </button>
        </div>
        <ul v-if="recentItems.length" class="recent-list">
          <li v-for="r in recentItems" :key="r.item.c" class="recent-item">
            <router-link :to="`/char/${encodeURIComponent(r.item.c)}`" class="recent-item__link">
              <span class="recent-item__char" aria-hidden="true">{{ r.item.c }}</span>
              <span class="recent-item__meta">
                <span class="recent-item__pinyin">{{ r.item.p.join(' / ') }}</span>
                <span class="recent-item__level">{{ levelLabel(r.item.l) }} · 部首 {{ r.item.r }} · {{ r.item.s }} 画</span>
              </span>
            </router-link>
            <button
              type="button"
              class="icon-btn"
              :aria-label="`删除最近查过的“${r.item.c}”`"
              @click="removeRecent(r.item.c)"
            >
              <AppIcon name="close" :size="18" />
            </button>
          </li>
        </ul>
        <p v-else class="card" style="color: var(--muted); font-size: 16px">
          还没有最近查过的字，查一个字后会显示在这里。
        </p>
      </section>
    </template>

    <ConfirmDialog
      :open="showClearRecent"
      title="清空最近查过？"
      message="将清空全部最近查过记录，收藏和查看记录不受影响。"
      confirm-text="清空"
      danger
      @confirm="clearRecent"
      @cancel="showClearRecent = false"
    />
  </div>
</template>

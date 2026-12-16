<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useCatalogStore } from '../stores/catalog'
import { useSavedStore } from '../stores/saved'
import { LEVEL_DESCRIPTIONS, LEVEL_ORDER, isLevel, levelLabel, levelName } from '../lib/labels'
import CharTile from '../components/CharTile.vue'
import ErrorCard from '../components/ErrorCard.vue'
import EmptyCard from '../components/EmptyCard.vue'
import AppIcon from '../components/AppIcon.vue'

const route = useRoute()
const catalog = useCatalogStore()
const saved = useSavedStore()

const onlyUnviewed = ref(false)

const levelParam = computed(() => {
  const p = route.params.level
  return Array.isArray(p) ? p[0] ?? '' : p ?? ''
})
const level = computed(() => (isLevel(levelParam.value) ? levelParam.value : null))
const valid = computed(() => level.value !== null)

const chars = computed(() => (level.value && catalog.loaded ? catalog.charsOfLevel(level.value) : []))
const viewedCount = computed(() => {
  let n = 0
  for (const c of chars.value) if (saved.isViewed(c.c)) n++
  return n
})
const unviewedCount = computed(() => Math.max(0, chars.value.length - viewedCount.value))
const percent = computed(() => {
  const total = chars.value.length
  if (!total || viewedCount.value === 0) return 0
  // 看过至少一个字就显示不少于 1% 的进度，避免进度条和读屏数值一直停在 0
  return Math.min(100, Math.max(1, Math.round((viewedCount.value / total) * 100)))
})

const shown = computed(() => (onlyUnviewed.value ? chars.value.filter((c) => !saved.isViewed(c.c)) : chars.value))

const title = computed(() => (level.value ? `${levelLabel(level.value)} · ${levelName(level.value)}` : '分级'))
const description = computed(() => (level.value ? LEVEL_DESCRIPTIONS[level.value] : ''))

function selectLevel(lv: string): void {
  onlyUnviewed.value = false
  void lv
}

watch(levelParam, () => {
  onlyUnviewed.value = false
  document.title = `${title.value} · 汉字小字典`
})

onMounted(() => {
  catalog.load()
  document.title = `${title.value} · 汉字小字典`
})
</script>

<template>
  <div class="page">
    <EmptyCard
      v-if="!valid"
      icon="search"
      title="没有这个级别"
      desc="级别分为 1 到 6 级和扩展，可以回到 1 级开始，或者从首页按级别选择。"
    >
      <router-link class="btn btn-primary" to="/level/1">去 1 级</router-link>
      <router-link class="btn btn-ghost" to="/">回首页</router-link>
    </EmptyCard>

    <template v-else>
      <div class="page-head">
        <h1 class="page-title">{{ title }}</h1>
        <p class="page-sub">{{ description }}</p>
      </div>

      <div class="card level-progress" :class="`lv-${levelParam}`" aria-label="学习进度">
        <div class="level-progress__top">
          <span class="level-progress__label">已查看</span>
          <span class="level-progress__num">{{ viewedCount }} <span aria-hidden="true">/</span><span class="sr-only">共</span> {{ chars.length }} 字</span>
        </div>
        <div class="progress" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100" :aria-label="`本级已查看 ${percent}%`">
          <div class="progress__bar" :style="{ width: percent + '%' }"></div>
        </div>
        <p class="level-progress__hint">
          {{ viewedCount === 0 ? '还没有查看过这一级的字，点开任意一个字就开始积累进度。' : percent >= 100 ? '这一级的字都看过了，真棒！' : `还有 ${unviewedCount} 个字没看过。` }}
        </p>
      </div>

      <ErrorCard v-if="catalog.error" class="section" :desc="catalog.errorDetail" @retry="catalog.load(true)" />

      <template v-else>
        <div class="filter-row">
          <p class="result-count" role="status" aria-live="polite">
            <template v-if="!catalog.loaded">正在加载字表…</template>
            <template v-else-if="onlyUnviewed">未查看 <strong>{{ shown.length }}</strong> 字</template>
            <template v-else>本级共 <strong>{{ chars.length }}</strong> 字</template>
          </p>
          <label class="switch">
            <span>只看未查看</span>
            <input v-model="onlyUnviewed" type="checkbox" role="switch" />
            <span class="switch__track" aria-hidden="true"></span>
          </label>
        </div>

        <div v-if="catalog.loading && !catalog.loaded" class="tile-grid" aria-label="正在加载本级汉字">
          <div v-for="n in 18" :key="n" class="skeleton" style="height: 86px; border-radius: 14px"></div>
        </div>

        <template v-else-if="catalog.loaded">
          <ul v-if="shown.length" class="tile-grid" aria-label="汉字列表">
            <li v-for="item in shown" :key="item.c">
              <CharTile :item="item" :to="`/char/${encodeURIComponent(item.c)}?from=level`" />
            </li>
          </ul>
          <EmptyCard
            v-else-if="onlyUnviewed && chars.length"
            icon="check"
            title="这一级的字都看过了"
            desc="关掉“只看未查看”可以重新浏览本级全部汉字，或者换一个级别继续学习。"
          >
            <button type="button" class="btn btn-primary" @click="onlyUnviewed = false">显示全部</button>
          </EmptyCard>
          <EmptyCard v-else icon="book" title="这一级暂时没有汉字" desc="换一个级别看看吧。">
            <router-link class="btn btn-primary" to="/">回首页</router-link>
          </EmptyCard>

          <p v-if="shown.length" class="tile-tip">小提示：在电脑上右键、在手机上长按字块，可以快速收藏。绿色对勾表示已经查看过。</p>
        </template>
      </template>

      <nav class="section" aria-label="切换级别">
        <h2 class="section__title" style="margin-bottom: 10px">切换级别</h2>
        <div class="radical-chips">
          <router-link
            v-for="lv in LEVEL_ORDER"
            :key="lv"
            :to="`/level/${lv}`"
            class="chip-btn"
            :class="{ 'is-current': lv === levelParam }"
            :aria-current="lv === levelParam ? 'page' : undefined"
            @click="selectLevel(lv)"
          >
            {{ levelLabel(lv) }}
          </router-link>
          <router-link class="chip-btn" to="/radical">
            <AppIcon name="radical" :size="18" />
            按部首查
          </router-link>
        </div>
      </nav>
    </template>
  </div>
</template>

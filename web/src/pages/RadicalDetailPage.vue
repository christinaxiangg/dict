<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useCatalogStore } from '../stores/catalog'
import { useSavedStore } from '../stores/saved'
import { charsOfRadical, groupByRemainingStrokes } from '../lib/search'
import { isHanziChar } from '../lib/pinyin'
import CharTile from '../components/CharTile.vue'
import ErrorCard from '../components/ErrorCard.vue'
import EmptyCard from '../components/EmptyCard.vue'
import AppIcon from '../components/AppIcon.vue'

const route = useRoute()
const catalog = useCatalogStore()
const saved = useSavedStore()

const onlyUnviewed = ref(false)

const radical = computed(() => {
  const p = route.params.radical
  return Array.isArray(p) ? p[0] ?? '' : p ?? ''
})
const valid = computed(() => Array.from(radical.value).length === 1 && isHanziChar(radical.value))

const chars = computed(() => {
  if (!valid.value || !catalog.loaded) return []
  const info = catalog.radicalInfo(radical.value)
  if (info) return charsOfRadical(catalog.chars, radical.value, info.s)
  return catalog.charsOfRadical(radical.value).sort((a, b) => a.s - b.s || a.o - b.o)
})

const radicalStrokes = computed(() => {
  const info = catalog.radicalInfo(radical.value)
  if (info) return info.s
  const list = chars.value
  return list.length ? Math.min(...list.map((c) => c.s)) : 0
})

const found = computed(() => chars.value.length > 0)

const viewedCount = computed(() => {
  let n = 0
  for (const c of chars.value) if (saved.isViewed(c.c)) n++
  return n
})
const unviewedCount = computed(() => Math.max(0, chars.value.length - viewedCount.value))

const shown = computed(() => (onlyUnviewed.value ? chars.value.filter((c) => !saved.isViewed(c.c)) : chars.value))

const groups = computed(() => groupByRemainingStrokes(shown.value, radicalStrokes.value))

function selectRadical(): void {
  onlyUnviewed.value = false
}

watch(radical, () => {
  onlyUnviewed.value = false
  document.title = `部首“${radical.value}” · 汉字小字典`
})

watch(
  () => catalog.loaded,
  (loaded) => {
    if (loaded && found.value) document.title = `部首“${radical.value}”查字 · 汉字小字典`
  },
)

onMounted(() => {
  catalog.load()
  document.title = `部首“${radical.value}” · 汉字小字典`
})
</script>

<template>
  <div class="page">
    <p class="crumbs">
      <router-link to="/radical" class="crumbs__link">
        <AppIcon name="arrow-left" :size="18" />
        全部部首
      </router-link>
    </p>

    <ErrorCard v-if="catalog.error" :desc="catalog.errorDetail" @retry="catalog.load(true)" />

    <div v-else-if="!catalog.loaded" aria-label="正在加载部首" role="status">
      <div class="skeleton" style="height: 132px; border-radius: 20px"></div>
      <div class="skeleton" style="height: 220px; margin-top: 18px; border-radius: 16px"></div>
    </div>

    <EmptyCard
      v-else-if="!valid || !found"
      icon="radical"
      :title="valid ? `没有找到部首“${radical}”` : '部首格式不对'"
      :desc="valid ? '这个字不在 3500 字表的部首里。可以回部首列表换一个部首，或者直接搜索汉字、拼音。' : '网址里的部首格式不对，回部首列表重新选一个吧。'"
    >
      <router-link class="btn btn-primary" to="/radical">全部部首</router-link>
      <router-link class="btn btn-ghost" to="/search">直接查字</router-link>
    </EmptyCard>

    <template v-else>
      <section class="card card--pad-lg" aria-labelledby="radical-title">
        <div class="radical-hero">
          <span class="radical-hero__glyph" aria-hidden="true">{{ radical }}</span>
          <div class="radical-hero__info">
            <h1 id="radical-title" class="page-title">部首“{{ radical }}”</h1>
            <p class="page-sub">
              {{ radicalStrokes }} 画 · 共 {{ chars.length }} 个字 · 已查看 {{ viewedCount }} 字 · 未查看 {{ unviewedCount }} 字
            </p>
            <p class="radical-hero__hint">同一组内按总笔画从少到多排列，组名是去掉部首后剩下的笔画数。</p>
          </div>
        </div>
      </section>

      <div class="filter-row">
        <p class="result-count" role="status" aria-live="polite">
          <template v-if="onlyUnviewed">未查看 <strong>{{ shown.length }}</strong> 字</template>
          <template v-else>共 <strong>{{ chars.length }}</strong> 字</template>
        </p>
        <label class="switch">
          <span>只看未查看</span>
          <input v-model="onlyUnviewed" type="checkbox" role="switch" />
          <span class="switch__track" aria-hidden="true"></span>
        </label>
      </div>

      <template v-if="groups.length">
        <section v-for="g in groups" :key="g.remaining" class="tile-section" :aria-labelledby="`rem-${g.remaining}`">
          <h2 :id="`rem-${g.remaining}`" class="tile-section__title">
            {{ g.remaining === 0 ? '部首本身' : `余 ${g.remaining} 画` }}
            <span class="tile-section__count">{{ g.chars.length }} 字</span>
          </h2>
          <ul class="tile-grid">
            <li v-for="item in g.chars" :key="item.c">
              <CharTile :item="item" :to="`/char/${encodeURIComponent(item.c)}?from=radical`" />
            </li>
          </ul>
        </section>
        <p class="tile-tip">小提示：在电脑上右键、在手机上长按字块，可以快速收藏。</p>
      </template>

      <EmptyCard
        v-else
        icon="check"
        title="这个部首下的字都看过了"
        desc="关掉“只看未查看”可以重新浏览全部汉字，或者换一个部首继续。"
      >
        <button type="button" class="btn btn-primary" @click="onlyUnviewed = false">显示全部</button>
        <router-link class="btn btn-ghost" to="/radical">换一个部首</router-link>
      </EmptyCard>
    </template>

    <nav class="section" aria-label="更多查字方式">
      <div class="radical-chips">
        <router-link class="chip-btn" to="/radical" @click="selectRadical">
          <AppIcon name="radical" :size="18" />
          全部部首
        </router-link>
        <router-link class="chip-btn" to="/search">
          <AppIcon name="search" :size="18" />
          搜索汉字或拼音
        </router-link>
      </div>
    </nav>
  </div>
</template>

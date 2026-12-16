<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useCatalogStore } from '../stores/catalog'
import ErrorCard from '../components/ErrorCard.vue'
import EmptyCard from '../components/EmptyCard.vue'

const catalog = useCatalogStore()

const groups = computed(() => {
  const list = (catalog.radicals?.radicals ?? []).filter((r) => r.c > 0)
  const map = new Map<number, typeof list>()
  for (const r of list) {
    const arr = map.get(r.s) ?? []
    arr.push(r)
    map.set(r.s, arr)
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([strokes, items]) => ({
      strokes,
      items: [...items].sort((a, b) => a.r.codePointAt(0)! - b.r.codePointAt(0)!),
    }))
})

onMounted(() => {
  catalog.load()
  document.title = '部首查字 · 汉字小字典'
})
</script>

<template>
  <div class="page">
    <div class="page-head">
      <h1 class="page-title">部首查字</h1>
      <p class="page-sub">按部首笔画从少到多排列，点部首就能看到这个部首下的所有字。比如“彳”部里能找到“行”。</p>
    </div>

    <ErrorCard v-if="catalog.error" :desc="catalog.errorDetail" @retry="catalog.load(true)" />

    <template v-else>
      <div v-if="!catalog.loaded || (!catalog.radicals && !catalog.radicalsError)" aria-label="正在加载部首" role="status">
        <div v-for="n in 6" :key="n" class="skeleton" style="height: 118px; margin-bottom: 14px; border-radius: 16px"></div>
      </div>

      <template v-else-if="catalog.radicals">
        <p class="card radicals-note">
          <span>共 <strong>{{ catalog.radicals.totalRadicals }}</strong> 个部首，覆盖 {{ catalog.chars.length }} 个字。{{ catalog.radicals.note }}</span>
        </p>
        <div class="radical-groups">
          <section v-for="g in groups" :key="g.strokes" class="radical-group" :aria-labelledby="`rad-group-${g.strokes}`">
            <h2 :id="`rad-group-${g.strokes}`" class="radical-group__title">{{ g.strokes }} 画部首 <span class="radical-group__count">（{{ g.items.length }} 个）</span></h2>
            <div class="radical-chips">
              <router-link
                v-for="r in g.items"
                :key="r.r"
                :to="`/radical/${encodeURIComponent(r.r)}`"
                class="radical-chip"
                :aria-label="`部首“${r.r}”，${r.s} 画，${r.c} 个字`"
              >
                <span aria-hidden="true">{{ r.r }}</span>
                <span class="radical-chip__count" aria-hidden="true" :data-count="r.c"></span>
              </router-link>
            </div>
          </section>
        </div>
      </template>

      <ErrorCard v-else-if="catalog.radicalsError" title="部首数据加载失败" :desc="catalog.radicalsError" @retry="catalog.loadRadicals(true)" />

      <EmptyCard v-else title="暂时没有部首数据" desc="请稍后重试，或者直接搜索汉字或拼音。">
        <router-link class="btn btn-primary" to="/search">去查字</router-link>
      </EmptyCard>
    </template>
  </div>
</template>

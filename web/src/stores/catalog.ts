import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  clearRadicalsCache,
  fetchIndex,
  fetchRadicals,
  type IndexChar,
  type Level,
  type Manifest,
  type RadicalInfo,
  type RadicalsData,
  DataError,
} from '../lib/data'
import { compareBrowse } from '../lib/search'

function detailOf(err: unknown): string {
  if (err instanceof DataError) return err.message
  return '请检查网络连接后再试。'
}

export const useCatalogStore = defineStore('catalog', () => {
  const manifest = ref<Manifest | null>(null)
  const chars = ref<IndexChar[]>([])
  const radicals = ref<RadicalsData | null>(null)
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref('')
  const errorDetail = ref('')
  const radicalsError = ref('')
  let inflight: Promise<void> | null = null

  const byChar = computed(() => {
    const map = new Map<string, IndexChar>()
    for (const c of chars.value) map.set(c.c, c)
    return map
  })

  const byLevel = computed(() => {
    const map = new Map<Level, IndexChar[]>()
    for (const c of chars.value) {
      const list = map.get(c.l) ?? []
      list.push(c)
      map.set(c.l, list)
    }
    for (const list of map.values()) list.sort(compareBrowse)
    return map
  })

  const byRadical = computed(() => {
    const map = new Map<string, IndexChar[]>()
    for (const c of chars.value) {
      const list = map.get(c.r) ?? []
      list.push(c)
      map.set(c.r, list)
    }
    return map
  })

  const radicalInfoByChar = computed(() => {
    const map = new Map<string, RadicalInfo>()
    for (const r of radicals.value?.radicals ?? []) map.set(r.r, r)
    return map
  })

  const published = computed(() => chars.value.filter((c) => c.h === 1))

  async function loadRadicals(force = false): Promise<void> {
    if (radicals.value && !force) return
    if (force) clearRadicalsCache()
    radicalsError.value = ''
    try {
      radicals.value = await fetchRadicals()
    } catch (err) {
      radicalsError.value = detailOf(err)
    }
  }

  async function load(force = false): Promise<void> {
    if (loaded.value && !force) return
    if (inflight) return inflight
    loading.value = true
    error.value = ''
    errorDetail.value = ''
    inflight = (async () => {
      try {
        const [indexResult, radicalsResult] = await Promise.allSettled([fetchIndex(), fetchRadicals()])
        if (indexResult.status === 'fulfilled') {
          manifest.value = indexResult.value.manifest
          chars.value = indexResult.value.chars
          loaded.value = true
        } else {
          error.value = '加载失败，请刷新重试'
          errorDetail.value = detailOf(indexResult.reason)
        }
        if (radicalsResult.status === 'fulfilled') {
          radicals.value = radicalsResult.value
          radicalsError.value = ''
        } else {
          radicalsError.value = detailOf(radicalsResult.reason)
        }
      } finally {
        loading.value = false
        inflight = null
      }
    })()
    return inflight
  }

  function find(ch: string): IndexChar | undefined {
    return byChar.value.get(ch)
  }

  function charsOfLevel(level: Level): IndexChar[] {
    return byLevel.value.get(level) ?? []
  }

  function charsOfRadical(radical: string): IndexChar[] {
    return byRadical.value.get(radical) ?? []
  }

  function radicalInfo(radical: string): RadicalInfo | undefined {
    return radicalInfoByChar.value.get(radical)
  }

  return {
    manifest,
    chars,
    radicals,
    loading,
    loaded,
    error,
    errorDetail,
    radicalsError,
    byChar,
    byLevel,
    byRadical,
    radicalInfoByChar,
    published,
    load,
    loadRadicals,
    find,
    charsOfLevel,
    charsOfRadical,
    radicalInfo,
  }
})

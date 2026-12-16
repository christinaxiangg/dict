import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { STORAGE_KEYS, storage } from '../lib/storage'

export interface SavedItem {
  c: string
  at: number
}

function sanitizeItems(raw: unknown, limit?: number): SavedItem[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SavedItem[] = []
  for (const it of raw) {
    if (!it || typeof it !== 'object') continue
    const c = (it as SavedItem).c
    const at = Number((it as SavedItem).at)
    if (typeof c !== 'string' || Array.from(c).length !== 1) continue
    if (seen.has(c)) continue
    seen.add(c)
    out.push({ c, at: Number.isFinite(at) ? at : 0 })
  }
  out.sort((a, b) => b.at - a.at)
  return typeof limit === 'number' ? out.slice(0, limit) : out
}

function sanitizeChars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const c of raw) {
    if (typeof c === 'string' && Array.from(c).length === 1 && !out.includes(c)) out.push(c)
  }
  return out
}

export const useSavedStore = defineStore('saved', () => {
  const storageAvailable = storage.available

  const favorites = ref<SavedItem[]>(sanitizeItems(storage.readJson<unknown>(STORAGE_KEYS.favorites, [])))
  const recent = ref<SavedItem[]>(sanitizeItems(storage.readJson<unknown>(STORAGE_KEYS.recent, []), 10))
  const viewed = ref<string[]>(sanitizeChars(storage.readJson<unknown>(STORAGE_KEYS.viewed, [])))
  const pinyinOn = ref<boolean>(storage.getRaw(STORAGE_KEYS.pinyin) !== '0')
  const guideDismissed = ref<boolean>(storage.getRaw(STORAGE_KEYS.guide) === '1')

  const favoriteSet = computed(() => new Set(favorites.value.map((f) => f.c)))
  const viewedSet = computed(() => new Set(viewed.value))

  const persistFavorites = () => storage.writeJson(STORAGE_KEYS.favorites, favorites.value)
  const persistRecent = () => storage.writeJson(STORAGE_KEYS.recent, recent.value)
  const persistViewed = () => storage.writeJson(STORAGE_KEYS.viewed, viewed.value)

  function isFavorite(ch: string): boolean {
    return favoriteSet.value.has(ch)
  }

  function toggleFavorite(ch: string): boolean {
    if (favoriteSet.value.has(ch)) {
      favorites.value = favorites.value.filter((f) => f.c !== ch)
      persistFavorites()
      return false
    }
    favorites.value = [{ c: ch, at: Date.now() }, ...favorites.value.filter((f) => f.c !== ch)]
    persistFavorites()
    return true
  }

  function removeFavorite(ch: string): void {
    if (!favoriteSet.value.has(ch)) return
    favorites.value = favorites.value.filter((f) => f.c !== ch)
    persistFavorites()
  }

  function clearFavorites(): void {
    favorites.value = []
    persistFavorites()
  }

  function isViewed(ch: string): boolean {
    return viewedSet.value.has(ch)
  }

  function markViewed(ch: string): void {
    if (viewedSet.value.has(ch)) return
    viewed.value = [...viewed.value, ch]
    persistViewed()
  }

  function clearViewed(): void {
    viewed.value = []
    persistViewed()
  }

  function addRecent(ch: string): void {
    recent.value = [{ c: ch, at: Date.now() }, ...recent.value.filter((r) => r.c !== ch)].slice(0, 10)
    persistRecent()
  }

  function removeRecent(ch: string): void {
    recent.value = recent.value.filter((r) => r.c !== ch)
    persistRecent()
  }

  function clearRecent(): void {
    recent.value = []
    persistRecent()
  }

  function viewedCountIn(chars: string[]): number {
    let n = 0
    for (const c of chars) if (viewedSet.value.has(c)) n++
    return n
  }

  function setPinyin(on: boolean): void {
    pinyinOn.value = on
    storage.setRaw(STORAGE_KEYS.pinyin, on ? '1' : '0')
  }

  function togglePinyin(): void {
    setPinyin(!pinyinOn.value)
  }

  function dismissGuide(): void {
    guideDismissed.value = true
    storage.setRaw(STORAGE_KEYS.guide, '1')
  }

  return {
    storageAvailable,
    favorites,
    recent,
    viewed,
    viewedSet,
    pinyinOn,
    guideDismissed,
    favoriteSet,
    isFavorite,
    toggleFavorite,
    removeFavorite,
    clearFavorites,
    isViewed,
    markViewed,
    clearViewed,
    addRecent,
    removeRecent,
    clearRecent,
    viewedCountIn,
    setPinyin,
    togglePinyin,
    dismissGuide,
  }
})

/** 静态数据获取层：manifest、索引、单字、词表、部首、笔顺。 */

export type Level = '1' | '2' | '3' | '4' | '5' | '6' | 'ext'

export interface IndexChar {
  c: string
  p: string[]
  n: string[]
  l: Level
  o: number
  r: string
  s: number
  h: 0 | 1
}

export interface TextItem {
  t: string
  py: (string | null)[]
}

export interface Reading {
  pinyin: string
  audio: string
  meanings: TextItem[]
  words: TextItem[]
  sentences: TextItem[]
}

export interface ImageInfo {
  file: string
  source: string
  license: string
  author: string
  url: string
}

export interface CharEntry {
  char: string
  level: Level
  radical: string
  strokes: number
  readings: Reading[]
  image: ImageInfo | null
  reviewedAt?: string
}

export interface ManifestChar {
  char: string
  file: string
  level: Level
  strokes: number
  readings: string[]
}

export interface Manifest {
  schemaVersion: number
  buildId: string
  date: string
  index: { file: string; version: number; sha256: string; bytes: number }
  counts: {
    catalog: number
    published: number
    placeholder: number
    strokes: number
    audio: number
    wordShards: number
    shards: number
  }
  chars: ManifestChar[]
  shards: { shard: string; file: string; chars: string[] }[]
  strokes: { dir: string; chars: string[] }
  audio: { dir: string; manifest: string }
  words: { dir: string; total: number; vocab: number; dict: number; withExamples: number; shards: string[] }
}

export interface WordEntry {
  w: string
  p: string
  py: (string | null)[]
  lv: Level
  lo: number
  pos: string
  src: 'vocab' | 'dict'
  ex: TextItem[]
}

export interface RadicalInfo {
  r: string
  s: number
  c: number
}

export interface RadicalsData {
  note: string
  totalRadicals: number
  top20: string[]
  radicals: RadicalInfo[]
}

export type DataErrorKind = 'offline' | 'network' | 'http' | 'parse'

export class DataError extends Error {
  kind: DataErrorKind
  status?: number
  constructor(kind: DataErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'DataError'
    this.kind = kind
    this.status = status
  }
}

export function assetUrl(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '/')
  return base + path.replace(/^\/+/, '')
}

export function hexOf(ch: string): string {
  return ch.codePointAt(0)!.toString(16).padStart(4, '0')
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(assetUrl(path), init)
  } catch (err) {
    if (isOffline()) throw new DataError('offline', '当前离线，且本页数据尚未缓存。')
    throw new DataError('network', '网络连接失败，请检查网络后重试。')
  }
  if (!res.ok) {
    throw new DataError('http', `数据请求失败（${res.status}）`, res.status)
  }
  try {
    return (await res.json()) as T
  } catch {
    throw new DataError('parse', '数据格式有误，无法读取。')
  }
}

export interface LoadedIndex {
  manifest: Manifest
  chars: IndexChar[]
}

export async function fetchIndex(): Promise<LoadedIndex> {
  const manifest = await fetchJson<Manifest>('data/manifest.json', { cache: 'no-cache' })
  if (!manifest || !manifest.index || !manifest.index.file || !Array.isArray(manifest.chars)) {
    throw new DataError('parse', '数据清单格式有误。')
  }
  const index = await fetchJson<{ v: number; chars: IndexChar[] }>(manifest.index.file)
  if (!index || !Array.isArray(index.chars)) {
    throw new DataError('parse', '字表索引格式有误。')
  }
  return { manifest, chars: index.chars }
}

const charCache = new Map<string, CharEntry>()
const wordShardCache = new Map<string, WordEntry[]>()
const radicalsCache: { value: RadicalsData | null } = { value: null }

export function clearCharCache(ch?: string): void {
  if (ch) charCache.delete(ch)
  else charCache.clear()
}

/** 读取已发布单字；未发布（404）返回 null。离线且未缓存时抛出 kind='offline'。 */
export async function fetchCharEntry(ch: string): Promise<CharEntry | null> {
  const cached = charCache.get(ch)
  if (cached) return cached
  try {
    const entry = await fetchJson<CharEntry>(`data/chars/${hexOf(ch)}.json`, { cache: 'no-cache' })
    if (!entry || entry.char !== ch || !Array.isArray(entry.readings)) {
      throw new DataError('parse', '单字数据格式有误。')
    }
    charCache.set(ch, entry)
    return entry
  } catch (err) {
    if (err instanceof DataError && err.kind === 'http' && err.status === 404) {
      return null
    }
    throw err
  }
}

export async function fetchWordShard(firstChar: string): Promise<WordEntry[]> {
  const key = hexOf(firstChar)
  const cached = wordShardCache.get(key)
  if (cached) return cached
  try {
    const data = await fetchJson<{ shard: string; words: WordEntry[] }>(`data/words/${key}.json`, { cache: 'no-cache' })
    const words = Array.isArray(data.words) ? data.words : []
    wordShardCache.set(key, words)
    return words
  } catch (err) {
    if (err instanceof DataError && err.kind === 'http' && err.status === 404) {
      wordShardCache.set(key, [])
      return []
    }
    throw err
  }
}

export async function fetchWordsStartingWith(firstChar: string, query: string): Promise<WordEntry[]> {
  const all = await fetchWordShard(firstChar)
  return all.filter((w) => w.w === query)
}

export async function fetchRadicals(): Promise<RadicalsData> {
  if (radicalsCache.value) return radicalsCache.value
  const data = await fetchJson<RadicalsData>('data/radicals.json', { cache: 'no-cache' })
  if (!data || !Array.isArray(data.radicals)) throw new DataError('parse', '部首数据格式有误。')
  radicalsCache.value = data
  return data
}

/** 懒加载笔顺数据（汉字 → hanzi-writer-data JSON） */
export async function fetchStrokeData(ch: string): Promise<unknown> {
  return fetchJson<unknown>(`strokes/${ch}.json`, { cache: 'no-cache' })
}

export function clearRadicalsCache(): void {
  radicalsCache.value = null
}

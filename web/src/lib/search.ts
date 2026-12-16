/** 纯函数检索工具（可单元测试）。 */
import type { IndexChar } from './data'
import { matchRank, parseSyllable, type ParsedSyllable } from './pinyin'

export interface MatchedSyllable {
  index: number
  pinyin: string
  kind: 'exact' | 'ignore'
}

export interface PinyinSearchHit {
  item: IndexChar
  rank: 0 | 1
  matched: MatchedSyllable[]
}

export function compareBrowse(a: IndexChar, b: IndexChar): number {
  return a.o - b.o || a.s - b.s || a.c.codePointAt(0)! - b.c.codePointAt(0)!
}

/**
 * 拼音检索：声调完全匹配优先，其次忽略声调匹配；同级按级别、笔画、码点升序。
 */
export function searchByPinyin(chars: IndexChar[], raw: string): PinyinSearchHit[] {
  const query: ParsedSyllable | null = parseSyllable(raw)
  if (!query) return []
  const hits: PinyinSearchHit[] = []
  for (const item of chars) {
    const matched: MatchedSyllable[] = []
    let best: 0 | 1 | null = null
    item.p.forEach((p, index) => {
      const rank = matchRank(query, p)
      if (rank === null) return
      matched.push({ index, pinyin: p, kind: rank === 0 ? 'exact' : 'ignore' })
      if (best === null || rank < best) best = rank
    })
    if (best !== null && matched.length) hits.push({ item, rank: best, matched })
  }
  return hits.sort((a, b) => a.rank - b.rank || compareBrowse(a.item, b.item))
}

/** 按部首查字：先按余下笔画（总笔画减部首笔画）升序，再按总笔画、码点升序 */
export function charsOfRadical(chars: IndexChar[], radical: string, radicalStrokes: number): IndexChar[] {
  return chars
    .filter((c) => c.r === radical)
    .sort((a, b) => a.s - radicalStrokes - (b.s - radicalStrokes) || a.s - b.s || a.c.codePointAt(0)! - b.c.codePointAt(0)!)
}

/** 按剩余笔画把部首字分组 */
export function groupByRemainingStrokes(chars: IndexChar[], radicalStrokes: number): { remaining: number; chars: IndexChar[] }[] {
  const map = new Map<number, IndexChar[]>()
  for (const c of chars) {
    const remaining = Math.max(0, c.s - radicalStrokes)
    const list = map.get(remaining) ?? []
    list.push(c)
    map.set(remaining, list)
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([remaining, list]) => ({
      remaining,
      chars: list.sort((a, b) => a.s - b.s || a.c.codePointAt(0)! - b.c.codePointAt(0)!),
    }))
}

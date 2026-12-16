import { describe, expect, it } from 'vitest'
import type { IndexChar } from '../data'
import { charsOfRadical, compareBrowse, groupByRemainingStrokes, searchByPinyin } from '../search'

function mk(c: string, p: string[], l: IndexChar['l'], o: number, s: number, r = '口'): IndexChar {
  return { c, p, n: [], l, o, r, s, h: 1 }
}

// 合成的小字表：覆盖多音字、声调、级别和部首
const chars: IndexChar[] = [
  mk('好', ['hǎo', 'hào'], '1', 1, 6),
  mk('号', ['hào', 'háo'], '2', 2, 5),
  mk('毫', ['háo'], '4', 4, 11),
  mk('豪', ['háo'], '4', 4, 14),
  mk('行', ['xíng', 'háng'], '3', 3, 6, '彳'),
  mk('航', ['háng'], '4', 4, 10, '舟'),
  mk('旅', ['lǚ'], '3', 3, 10, '方'),
  mk('绿', ['lǜ', 'lù'], '3', 3, 11, '纟'),
  mk('的', ['de', 'dí', 'dì'], '1', 1, 8, '白'),
  mk('得', ['dé', 'de', 'děi'], '2', 2, 11, '彳'),
  mk('街', ['jiē'], '3', 3, 12, '彳'),
  mk('们', ['men'], '1', 1, 5, '亻'),
]

describe('compareBrowse 排序', () => {
  it('先按级别顺序，再按笔画，再按码点', () => {
    const sorted = [...chars].sort(compareBrowse).map((c) => c.c)
    // “们”（1 级，5 画）排在“好”（1 级，6 画）前面；“的”也是 1 级，但 8 画
    expect(sorted.slice(0, 3)).toEqual(['们', '好', '的'])
    expect(sorted[sorted.length - 1]).toBe('豪')
    expect(compareBrowse(mk('乙', [], '1', 1, 5), mk('乙', [], '2', 2, 1))).toBeLessThan(0)
    expect(compareBrowse(mk('乙', [], '1', 1, 5), mk('乙', [], '1', 1, 6))).toBeLessThan(0)
    expect(compareBrowse(mk('乙', [], '1', 1, 5), mk('甲', [], '1', 1, 5))).toBeLessThan(0)
  })
})

describe('searchByPinyin 拼音检索', () => {
  it('无效输入返回空数组', () => {
    expect(searchByPinyin(chars, '')).toEqual([])
    expect(searchByPinyin(chars, 'hao3zi')).toEqual([])
  })

  it('不带声调：所有同音节字都返回，按级别、笔画、码点排序', () => {
    const hits = searchByPinyin(chars, 'hao')
    expect(hits.map((h) => h.item.c)).toEqual(['好', '号', '毫', '豪'])
    expect(hits.every((h) => h.rank === 1)).toBe(true)
    expect(hits[0].matched).toEqual([
      { index: 0, pinyin: 'hǎo', kind: 'ignore' },
      { index: 1, pinyin: 'hào', kind: 'ignore' },
    ])
  })

  it('hao3：三声完全匹配优先，其余异声调排后', () => {
    const hits = searchByPinyin(chars, 'hao3')
    expect(hits.map((h) => h.item.c)).toEqual(['好', '号', '毫', '豪'])
    expect(hits[0].rank).toBe(0)
    expect(hits[0].matched[0]).toEqual({ index: 0, pinyin: 'hǎo', kind: 'exact' })
    // “好”的第二个读音 hào 也匹配（忽略声调），“号”的 hào、háo 都只算忽略声调
    const hao = hits[0]
    expect(hao.matched).toHaveLength(2)
    expect(hits[1].matched).toEqual([
      { index: 0, pinyin: 'hào', kind: 'ignore' },
      { index: 1, pinyin: 'háo', kind: 'ignore' },
    ])
  })

  it('hao4：四声完全匹配的“好（hào）”“号（hào）”排在前面', () => {
    const hits = searchByPinyin(chars, 'hao4')
    expect(hits.slice(0, 2).map((h) => h.item.c)).toEqual(['好', '号'])
    expect(hits.slice(0, 2).every((h) => h.rank === 0)).toBe(true)
    // 多音字“好”的第二个读音 hào 完全匹配，并返回读音序号 1
    expect(hits[0].matched[1]).toEqual({ index: 1, pinyin: 'hào', kind: 'exact' })
    expect(hits[1].matched[0]).toEqual({ index: 0, pinyin: 'hào', kind: 'exact' })
    expect(hits.slice(2).every((h) => h.rank === 1)).toBe(true)
  })

  it('hǎo 与 hao3 结果一致', () => {
    expect(searchByPinyin(chars, 'hǎo').map((h) => h.item.c)).toEqual(searchByPinyin(chars, 'hao3').map((h) => h.item.c))
  })

  it('多音字按输入音节匹配对应读音，并返回读音序号', () => {
    const xing = searchByPinyin(chars, 'xing')
    expect(xing.map((h) => h.item.c)).toEqual(['行'])
    expect(xing[0].matched).toEqual([{ index: 0, pinyin: 'xíng', kind: 'ignore' }])
    const hang = searchByPinyin(chars, 'hang2')
    expect(hang.map((h) => h.item.c)).toEqual(['行', '航'])
    expect(hang[0].matched).toEqual([{ index: 1, pinyin: 'háng', kind: 'exact' }])
    expect(hang[0].rank).toBe(0)
  })

  it('v / ü / u: 写法等价：lv、lü3、lu:4', () => {
    expect(searchByPinyin(chars, 'lv').map((h) => h.item.c).sort()).toEqual(['绿', '旅'].sort())
    const lv4 = searchByPinyin(chars, 'lv4')
    expect(lv4[0].item.c).toBe('绿')
    expect(lv4[0].matched[0]).toEqual({ index: 0, pinyin: 'lǜ', kind: 'exact' })
    const lv3 = searchByPinyin(chars, 'lü3')
    expect(lv3[0].item.c).toBe('旅')
    expect(lv3[0].rank).toBe(0)
    expect(searchByPinyin(chars, 'lu:4')[0].item.c).toBe('绿')
  })

  it('轻声与多音字：de5 完全匹配“的”“得”的轻声读音', () => {
    const de5 = searchByPinyin(chars, 'de5')
    expect(de5.map((h) => h.item.c)).toEqual(['的', '得'])
    expect(de5[0].rank).toBe(0)
    // “的”的 dí、dì 韵母是 i，不是 de，不匹配
    expect(de5[0].matched).toEqual([{ index: 0, pinyin: 'de', kind: 'exact' }])
    const de = searchByPinyin(chars, 'de')
    expect(de.map((h) => h.item.c)).toEqual(['的', '得'])
    expect(de.every((h) => h.rank === 1)).toBe(true)
  })

  it('没有匹配返回空数组；声调不同的同音节字仍会作为忽略声调结果返回', () => {
    expect(searchByPinyin(chars, 'zzz')).toEqual([])
    expect(searchByPinyin(chars, 'qiang')).toEqual([])
    const xing4 = searchByPinyin(chars, 'xing4')
    expect(xing4.map((h) => h.item.c)).toEqual(['行'])
    expect(xing4[0].rank).toBe(1)
    expect(xing4[0].matched).toEqual([{ index: 0, pinyin: 'xíng', kind: 'ignore' }])
  })
})

describe('部首查字', () => {
  it('charsOfRadical：按去除部首后的剩余笔画、总笔画、码点排序', () => {
    const list = charsOfRadical(chars, '彳', 3)
    expect(list.map((c) => c.c)).toEqual(['行', '得', '街'])
    expect(charsOfRadical(chars, '亻', 2).map((c) => c.c)).toEqual(['们'])
    expect(charsOfRadical(chars, '无', 4)).toEqual([])
  })

  it('groupByRemainingStrokes：按剩余笔画分组并升序', () => {
    const groups = groupByRemainingStrokes(charsOfRadical(chars, '彳', 3), 3)
    expect(groups.map((g) => g.remaining)).toEqual([3, 8, 9])
    expect(groups[0].chars.map((c) => c.c)).toEqual(['行'])
    expect(groups[1].chars.map((c) => c.c)).toEqual(['得'])
    expect(groups[2].chars.map((c) => c.c)).toEqual(['街'])
  })

  it('剩余笔画不会小于 0', () => {
    const groups = groupByRemainingStrokes([mk('甲', [], '1', 1, 2)], 5)
    expect(groups).toHaveLength(1)
    expect(groups[0].remaining).toBe(0)
  })
})

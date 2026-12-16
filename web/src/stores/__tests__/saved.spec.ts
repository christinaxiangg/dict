import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

const FAV_KEY = 'hz-favorites'
const RECENT_KEY = 'hz-recent'
const VIEWED_KEY = 'hz-viewed'
const PINYIN_KEY = 'hz-pinyin'
const GUIDE_KEY = 'hz-guide-dismissed'

async function freshStore() {
  const { useSavedStore } = await import('../saved')
  setActivePinia(createPinia())
  return useSavedStore()
}

describe('saved store 收藏 / 最近 / 已查看 / 拼音开关', () => {
  beforeEach(() => {
    window.localStorage.clear()
    setActivePinia(createPinia())
  })

  it('收藏与取消收藏：最新收藏排在最前，并持久化到 hz-favorites', async () => {
    const saved = await freshStore()
    expect(saved.favorites).toEqual([])
    expect(saved.toggleFavorite('行')).toBe(true)
    expect(saved.toggleFavorite('好')).toBe(true)
    expect(saved.isFavorite('行')).toBe(true)
    expect(saved.favorites.map((f) => f.c)).toEqual(['好', '行'])
    expect(saved.favorites.every((f) => typeof f.at === 'number' && f.at > 0)).toBe(true)
    expect(JSON.parse(window.localStorage.getItem(FAV_KEY)!)).toEqual(saved.favorites)

    expect(saved.toggleFavorite('行')).toBe(false)
    expect(saved.isFavorite('行')).toBe(false)
    expect(saved.favorites.map((f) => f.c)).toEqual(['好'])
    expect(JSON.parse(window.localStorage.getItem(FAV_KEY)!)).toEqual(saved.favorites)
  })

  it('再次收藏已取消的字会回到最前，不会重复', async () => {
    const saved = await freshStore()
    saved.toggleFavorite('行')
    saved.toggleFavorite('好')
    saved.removeFavorite('行')
    saved.toggleFavorite('行')
    expect(saved.favorites.map((f) => f.c)).toEqual(['行', '好'])
    expect(saved.favorites).toHaveLength(2)
  })

  it('clearFavorites 清空收藏并写入空数组', async () => {
    const saved = await freshStore()
    saved.toggleFavorite('行')
    saved.clearFavorites()
    expect(saved.favorites).toEqual([])
    expect(window.localStorage.getItem(FAV_KEY)).toBe('[]')
  })

  it('最近查过：去重、最新在前、最多保留 10 个', async () => {
    const saved = await freshStore()
    const list = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '甲', '乙']
    for (const c of list) saved.addRecent(c)
    expect(saved.recent).toHaveLength(10)
    expect(saved.recent.map((r) => r.c)).toEqual(['乙', '甲', '十', '九', '八', '七', '六', '五', '四', '三'])
    saved.addRecent('五')
    expect(saved.recent).toHaveLength(10)
    expect(saved.recent[0].c).toBe('五')
    expect(saved.recent.filter((r) => r.c === '五')).toHaveLength(1)
    expect(JSON.parse(window.localStorage.getItem(RECENT_KEY)!)).toHaveLength(10)

    saved.removeRecent('五')
    expect(saved.recent.some((r) => r.c === '五')).toBe(false)
    saved.clearRecent()
    expect(saved.recent).toEqual([])
    expect(window.localStorage.getItem(RECENT_KEY)).toBe('[]')
  })

  it('已查看：重复标记不会重复保存，可统计范围内数量并清除', async () => {
    const saved = await freshStore()
    saved.markViewed('行')
    saved.markViewed('行')
    saved.markViewed('好')
    expect(saved.viewed).toEqual(['行', '好'])
    expect(saved.isViewed('行')).toBe(true)
    expect(saved.isViewed('行'.replace('行', '好'))).toBe(true)
    expect(saved.isViewed('的')).toBe(false)
    expect(saved.viewedCountIn(['行', '好', '的'])).toBe(2)
    expect(JSON.parse(window.localStorage.getItem(VIEWED_KEY)!)).toEqual(['行', '好'])
    saved.clearViewed()
    expect(saved.viewed).toEqual([])
    expect(saved.isViewed('行')).toBe(false)
  })

  it('拼音开关与新手引导默认值及持久化', async () => {
    let saved = await freshStore()
    expect(saved.pinyinOn).toBe(true)
    expect(saved.guideDismissed).toBe(false)
    saved.togglePinyin()
    expect(saved.pinyinOn).toBe(false)
    expect(window.localStorage.getItem(PINYIN_KEY)).toBe('0')
    saved.setPinyin(true)
    expect(window.localStorage.getItem(PINYIN_KEY)).toBe('1')
    saved.dismissGuide()
    expect(saved.guideDismissed).toBe(true)
    expect(window.localStorage.getItem(GUIDE_KEY)).toBe('1')

    // 重新创建 store 会从 localStorage 恢复
    await nextTick()
    saved = await freshStore()
    expect(saved.pinyinOn).toBe(true)
    expect(saved.guideDismissed).toBe(true)
  })

  it('恢复时清洗非法数据（缺字段、重复、非单字、超长最近列表）', async () => {
    window.localStorage.setItem(FAV_KEY, JSON.stringify([
      { c: '行', at: 100 },
      { c: '行', at: 200 },
      { c: '好好', at: 300 },
      { at: 400 },
      'bad',
      { c: '好', at: 'not-a-number' },
      null,
    ]))
    window.localStorage.setItem(VIEWED_KEY, JSON.stringify(['行', '行', 123, 'ab', '好']))
    window.localStorage.setItem(RECENT_KEY, '{broken json')
    const saved = await freshStore()
    expect(saved.favorites.map((f) => f.c)).toEqual(['行', '好'])
    expect(saved.favorites[0].at).toBe(100)
    expect(saved.favorites[1].at).toBe(0)
    expect(saved.viewed).toEqual(['行', '好'])
    expect(saved.recent).toEqual([])
  })

  it('拼音开关为 0 时恢复为关闭，其余值视为开启', async () => {
    window.localStorage.setItem(PINYIN_KEY, '0')
    let saved = await freshStore()
    expect(saved.pinyinOn).toBe(false)
    window.localStorage.setItem(PINYIN_KEY, '1')
    saved = await freshStore()
    expect(saved.pinyinOn).toBe(true)
  })
})

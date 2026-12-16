import { describe, expect, it } from 'vitest'
import {
  displayQuery,
  extractHanzi,
  formatSyllable,
  hasHanzi,
  isHanziChar,
  matchRank,
  matchSyllable,
  parseSyllable,
  stripToneMarks,
  toneOf,
  tonelessKey,
} from '../pinyin'

describe('parseSyllable 拼音输入归一化', () => {
  it('不带声调的输入解析为忽略声调', () => {
    expect(parseSyllable('hao')).toMatchObject({ syllable: 'hao', tone: null, base: 'hao', normalized: 'hao' })
  })

  it('声调符号、数字调、大写和混合写法都归一为同一个小写带调写法', () => {
    const expected = { syllable: 'hǎo', tone: 3, base: 'hao', normalized: 'hǎo' }
    for (const raw of ['hǎo', 'hao3', 'HAO3', 'Hao3', 'haǒ', 'hǎo3', '  hao3  ', 'haǒ3']) {
      expect(parseSyllable(raw), raw).toMatchObject(expected)
    }
  })

  it('v、u: 和 ü 都表示 ü（ü 作韵母时）', () => {
    expect(parseSyllable('lv4')).toMatchObject({ syllable: 'lǜ', tone: 4, base: 'lv' })
    expect(parseSyllable('lü4')).toMatchObject({ syllable: 'lǜ', tone: 4, base: 'lv' })
    expect(parseSyllable('lu:4')).toMatchObject({ syllable: 'lǜ', tone: 4, base: 'lv' })
    expect(parseSyllable('LU:4')).toMatchObject({ syllable: 'lǜ', tone: 4, base: 'lv' })
    expect(parseSyllable('nv3')).toMatchObject({ syllable: 'nǚ', tone: 3, base: 'nv' })
    expect(parseSyllable('nü3')).toMatchObject({ syllable: 'nǚ', tone: 3, base: 'nv' })
    expect(parseSyllable('lv')).toMatchObject({ syllable: 'lü', tone: null, base: 'lv' })
    // ü 在 j/q/x/y 后写作 u，与 v 规则互不影响
    expect(parseSyllable('ju4')).toMatchObject({ syllable: 'jù', tone: 4, base: 'ju' })
    // 带两点的 ü 与数字调组合
    expect(parseSyllable('nǚ3')).toMatchObject({ syllable: 'nǚ', tone: 3, base: 'nv' })
  })

  it('轻声：5 或 0 表示轻声，未写声调表示忽略声调', () => {
    expect(parseSyllable('de')).toMatchObject({ syllable: 'de', tone: null, base: 'de' })
    expect(parseSyllable('de5')).toMatchObject({ syllable: 'de', tone: 0, base: 'de' })
    expect(parseSyllable('ma0')).toMatchObject({ syllable: 'ma', tone: 0, base: 'ma' })
  })

  it('带调零声母音节 i/u/ü 写作 y/w/yu 时保持原样', () => {
    expect(parseSyllable('yi1')).toMatchObject({ syllable: 'yī', tone: 1, base: 'yi' })
    expect(parseSyllable('wu3')).toMatchObject({ syllable: 'wǔ', tone: 3, base: 'wu' })
    expect(parseSyllable('yu2')).toMatchObject({ syllable: 'yú', tone: 2, base: 'yu' })
    expect(parseSyllable('yue4')).toMatchObject({ syllable: 'yuè', tone: 4, base: 'yue' })
  })

  it('空输入或带中间数字的输入返回 null', () => {
    expect(parseSyllable('')).toBeNull()
    expect(parseSyllable('   ')).toBeNull()
    expect(parseSyllable("''")).toBeNull()
    expect(parseSyllable('hao3zi')).toBeNull()
    expect(parseSyllable('3')).toBeNull()
    expect(parseSyllable('！？')).toBeNull()
  })

  it('去掉分隔符与多余标点', () => {
    expect(parseSyllable("xi'an")).toMatchObject({ syllable: 'xian', tone: null })
    expect(parseSyllable('hǎo!')).toMatchObject({ syllable: 'hǎo', tone: 3 })
  })
})

describe('formatSyllable 标调位置', () => {
  it('a > o > e 优先，iu 标在 u，ui 标在 i', () => {
    expect(formatSyllable('hao3')).toBe('hǎo')
    expect(formatSyllable('hao')).toBe('hao')
    expect(formatSyllable('guo2')).toBe('guó')
    expect(formatSyllable('xue2')).toBe('xué')
    expect(formatSyllable('liu2')).toBe('liú')
    expect(formatSyllable('jiu3')).toBe('jiǔ')
    expect(formatSyllable('gui4')).toBe('guì')
    expect(formatSyllable('shui3')).toBe('shuǐ')
    expect(formatSyllable('zhong1')).toBe('zhōng')
    expect(formatSyllable('nü3')).toBe('nǚ')
    expect(formatSyllable('lv4')).toBe('lǜ')
  })

  it('轻声不加符号，未指定声调保持原形', () => {
    expect(formatSyllable('de5')).toBe('de')
    expect(formatSyllable('ma0')).toBe('ma')
    expect(formatSyllable('de')).toBe('de')
    expect(formatSyllable('lü')).toBe('lü')
  })

  it('无法解析时原样返回', () => {
    expect(formatSyllable('')).toBe('')
    expect(formatSyllable('hao3zi')).toBe('hao3zi')
  })
})

describe('stripToneMarks / tonelessKey / toneOf', () => {
  it('去调得到 base 和声调', () => {
    expect(stripToneMarks('hǎo')).toEqual({ base: 'hao', tone: 3 })
    expect(stripToneMarks('lǜ')).toEqual({ base: 'lü', tone: 4 })
    expect(stripToneMarks('de')).toEqual({ base: 'de', tone: 0 })
    expect(tonelessKey('hǎo')).toBe('hao')
    expect(tonelessKey('lǜ')).toBe('lv')
    expect(tonelessKey('LǙ')).toBe('lv')
    expect(toneOf('hǎo')).toBe(3)
    expect(toneOf('de')).toBe(0)
  })
})

describe('matchSyllable / matchRank 匹配等级', () => {
  it('未指定声调时同 base 都算忽略声调', () => {
    const q = parseSyllable('hao')!
    expect(matchSyllable(q, 'hǎo')).toBe('ignore')
    expect(matchSyllable(q, 'hào')).toBe('ignore')
    expect(matchSyllable(q, 'háo')).toBe('ignore')
    expect(matchRank(q, 'hǎo')).toBe(1)
    expect(matchSyllable(q, 'he')).toBeNull()
    expect(matchRank(q, 'he')).toBeNull()
  })

  it('指定声调时同声调完全匹配，异声调降为忽略声调', () => {
    const q3 = parseSyllable('hao3')!
    expect(matchSyllable(q3, 'hǎo')).toBe('exact')
    expect(matchRank(q3, 'hǎo')).toBe(0)
    expect(matchSyllable(q3, 'hào')).toBe('ignore')
    expect(matchRank(q3, 'hào')).toBe(1)
    expect(matchRank(q3, 'háo')).toBe(1)
    expect(matchRank(q3, 'hāo')).toBe(1)
    expect(matchRank(q3, 'he')).toBeNull()
  })

  it('ü 的多种写法互相匹配（lü / lv / lu:）', () => {
    expect(matchSyllable(parseSyllable('lv4')!, 'lǜ')).toBe('exact')
    expect(matchSyllable(parseSyllable('lü4')!, 'lǜ')).toBe('exact')
    expect(matchSyllable(parseSyllable('lu:4')!, 'lǜ')).toBe('exact')
    expect(matchSyllable(parseSyllable('lv3')!, 'lǜ')).toBe('ignore')
    expect(matchSyllable(parseSyllable('nv3')!, 'nǚ')).toBe('exact')
    expect(matchSyllable(parseSyllable('lv')!, 'lǜ')).toBe('ignore')
    expect(matchSyllable(parseSyllable('lu')!, 'lǜ')).toBeNull()
  })

  it('轻声读音：de5 与 de 完全匹配，带调输入对轻声只算忽略声调', () => {
    expect(matchSyllable(parseSyllable('de5')!, 'de')).toBe('exact')
    expect(matchSyllable(parseSyllable('de')!, 'de')).toBe('ignore')
    expect(matchSyllable(parseSyllable('de1')!, 'de')).toBe('ignore')
    expect(matchSyllable(parseSyllable('de')!, 'de5')).toBe('ignore')
  })

  it('无效读音返回 null', () => {
    expect(matchSyllable(parseSyllable('hao')!, '')).toBeNull()
  })
})

describe('汉字判断与提取', () => {
  it('isHanziChar 只接受单个汉字', () => {
    expect(isHanziChar('行')).toBe(true)
    expect(isHanziChar('a')).toBe(false)
    expect(isHanziChar('行行')).toBe(false)
    expect(isHanziChar('，')).toBe(false)
  })

  it('hasHanzi 与 extractHanzi', () => {
    expect(hasHanzi('hao')).toBe(false)
    expect(hasHanzi('hǎo行')).toBe(true)
    expect(extractHanzi('我们步行回家。')).toEqual(['我', '们', '步', '行', '回', '家'])
    expect(extractHanzi('天天向上，天天')).toEqual(['天', '向', '上'])
    expect(extractHanzi('abc 123')).toEqual([])
  })

  it('displayQuery 展示标准带调写法', () => {
    expect(displayQuery('hao3')).toBe('hǎo')
    expect(displayQuery(' LV4 ')).toBe('lǜ')
    expect(displayQuery('')).toBe('')
  })
})

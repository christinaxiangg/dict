/**
 * 拼音归一化、数字调转声调符号与检索匹配。
 * 规则：
 *  - 输入去空格、转小写、v / u: 都视为 ü；
 *  - 数字调（hao3）转声调符号（hǎo），5 或 0 表示轻声；
 *  - 输出 { syllable, tone, normalized }，tone 为 null 表示未指定声调（忽略声调匹配）；
 *  - 匹配时 base 相同即可，声调完全相同优先于声调忽略。
 */

export type Tone = 0 | 1 | 2 | 3 | 4

export interface ParsedSyllable {
  /** 带声调符号的写法（未指定声调时为不带调的原形） */
  syllable: string
  /** 数字调：0 轻声，1–4 声调；null 表示输入没有指定声调 */
  tone: Tone | null
  /** 归一化后的写法（小写、带声调符号、无空格） */
  normalized: string
  /** 去调后的匹配键（ü 写作 v，如 lü → lv） */
  base: string
}

const VOWELS = ['a', 'o', 'e', 'i', 'u', 'ü'] as const

/** 每个韵母的 0–4 声写法（0 为轻声/原形） */
export const TONE_FORMS: Record<string, readonly string[]> = {
  a: ['a', 'ā', 'á', 'ǎ', 'à'],
  o: ['o', 'ō', 'ó', 'ǒ', 'ò'],
  e: ['e', 'ē', 'é', 'ě', 'è'],
  i: ['i', 'ī', 'í', 'ǐ', 'ì'],
  u: ['u', 'ū', 'ú', 'ǔ', 'ù'],
  ü: ['ü', 'ǖ', 'ǘ', 'ǚ', 'ǜ'],
}

const TONED_TO_BASE: Record<string, { base: string; tone: Tone }> = (() => {
  const map: Record<string, { base: string; tone: Tone }> = {}
  for (const v of VOWELS) {
    for (let t = 0; t <= 4; t++) {
      map[TONE_FORMS[v][t]] = { base: v, tone: t as Tone }
    }
  }
  return map
})()

/** 把输入的标点、声调符号都去掉，得到去调 base（ü 仍保留） */
export function stripToneMarks(text: string): { base: string; tone: Tone } {
  let base = ''
  let tone: Tone = 0
  for (const ch of text) {
    const info = TONED_TO_BASE[ch]
    if (info) {
      base += info.base
      if (info.tone !== 0) tone = info.tone
    } else {
      base += ch
    }
  }
  return { base, tone }
}

/** 逻辑调号位置：a > o > e；iu 标在 u，ui 标在 i；其余标在最后一个元音 */
function markToneOnBase(base: string, tone: Tone): string {
  if (tone === 0) return base
  const chars = Array.from(base)
  let idx = -1
  const find = (v: string) => chars.findIndex((c) => c === v || c === 'ü' && v === 'ü')
  idx = find('a')
  if (idx < 0) idx = find('o')
  if (idx < 0) idx = find('e')
  // 没有 a/o/e 时：iu 标在 u，ui 标在 i，都落在最后一个元音上；其余落在最后一个元音
  if (idx < 0) {
    for (let i = chars.length - 1; i >= 0; i--) {
      if (chars[i] === 'i' || chars[i] === 'u' || chars[i] === 'ü') {
        idx = i
        break
      }
    }
  }
  if (idx < 0) return base
  const v = chars[idx]
  const forms = TONE_FORMS[v]
  if (!forms) return base
  chars[idx] = forms[tone]
  return chars.join('')
}

export function toBaseKey(baseWithUmlaut: string): string {
  return baseWithUmlaut.replace(/ü/g, 'v')
}

/** 去掉声调符号，返回单字读音的基准键（ü → v） */
export function tonelessKey(pinyin: string): string {
  return toBaseKey(stripToneMarks(pinyin.toLowerCase()).base)
}

/** 单字读音的声调：0 为轻声（无声调符号），1–4 为声调 */
export function toneOf(pinyin: string): Tone {
  return stripToneMarks(pinyin.toLowerCase()).tone
}

/**
 * 解析拼音输入。无法解析时返回 null。
 * 例：hao → { syllable:'hao', tone:null, base:'hao' }；hǎo / hao3 → { syllable:'hǎo', tone:3 }；lv4 → lǜ。
 */
export function parseSyllable(raw: string): ParsedSyllable | null {
  if (!raw) return null
  let s = raw.normalize('NFKC').trim().toLowerCase()
  s = s.replace(/u:/g, 'ü').replace(/v/g, 'ü')
  s = s.replace(/[\s'’·-]/g, '')
  if (!s) return null
  // 只保留拉丁字母（含带声调符号的元音，如 ǎ、ǚ）和数字调
  s = s.replace(/[^\p{Script=Latin}0-9]/gu, '')
  if (!s) return null
  // 去掉声调符号后必须只剩基本拼音字母或 ü（此时 v 已替换为 ü）；只接受末尾至多一个数字调
  if (!/^[\p{Script=Latin}]+[0-9]?$/u.test(s)) return null

  let explicitTone: Tone | null = null
  const digitMatch = s.match(/([0-5])$/)
  if (digitMatch) {
    const d = Number(digitMatch[1])
    explicitTone = (d === 5 || d === 0 ? 0 : d) as Tone
    s = s.slice(0, -1)
  }
  if (!s) return null
  // 若数字调在中间（如 hao3zi），只接受末尾数字调；其余字符去掉数字
  if (/[0-9]/.test(s)) return null

  const { base: strippedBase, tone: markTone } = stripToneMarks(s)
  const baseWithUmlaut = strippedBase
  if (!baseWithUmlaut) return null

  let tone: Tone | null
  let syllable: string
  if (explicitTone !== null) {
    tone = explicitTone
    syllable = markToneOnBase(baseWithUmlaut, explicitTone)
  } else if (markTone !== 0) {
    tone = markTone
    syllable = markToneOnBase(baseWithUmlaut, markTone)
  } else {
    tone = null
    syllable = baseWithUmlaut
  }
  return {
    syllable,
    tone,
    normalized: syllable,
    base: toBaseKey(baseWithUmlaut),
  }
}

/** 把数字调或带调拼音格式化为带调写法（如 hao3 → hǎo、de → de、lv4 → lǜ） */
export function formatSyllable(pinyin: string): string {
  const parsed = parseSyllable(pinyin)
  if (!parsed) return pinyin
  const tone: Tone = parsed.tone ?? 0
  const baseWithUmlaut = parsed.base.replace(/v/g, 'ü')
  return markToneOnBase(baseWithUmlaut, tone)
}

export type MatchKind = 'exact' | 'ignore' | null

/** 查询音节与某个单字读音的匹配程度：声调完全相同 exact，仅基准相同 ignore，否则 null */
export function matchSyllable(query: ParsedSyllable, reading: string): MatchKind {
  const r = parseSyllable(reading)
  if (!r) return null
  if (r.base !== query.base) return null
  const readingTone: Tone = r.tone ?? 0
  if (query.tone === null) return 'ignore'
  return query.tone === readingTone ? 'exact' : 'ignore'
}

/** 读音在给定声调范围内的匹配等级（0 完全匹配，1 忽略声调，null 不匹配） */
export function matchRank(query: ParsedSyllable, reading: string): 0 | 1 | null {
  const kind = matchSyllable(query, reading)
  if (kind === 'exact') return 0
  if (kind === 'ignore') return 1
  return null
}

export function isHanziChar(ch: string): boolean {
  return /^[\u3400-\u9fff]$/.test(ch)
}

export function hasHanzi(text: string): boolean {
  return /[\u3400-\u9fff]/.test(text)
}

/** 提取文本中的汉字（去重，保持先后顺序） */
export function extractHanzi(text: string): string[] {
  const out: string[] = []
  for (const ch of Array.from(text)) {
    if (isHanziChar(ch) && !out.includes(ch)) out.push(ch)
  }
  return out
}

/** 拼音输入的标准展示：优先带调写法 */
export function displayQuery(raw: string): string {
  const p = parseSyllable(raw)
  if (!p) return raw.trim()
  return p.syllable
}

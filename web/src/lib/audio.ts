/** 词语与例句朗读：使用浏览器 speechSynthesis；没有中文语音或离线时隐藏按钮并提示。 */
import { reactive } from 'vue'
import { assetUrl } from './data'

export const speechState = reactive({
  supported: false,
  hasChineseVoice: false,
  offline: false,
  speakingId: '',
})

let currentUtterance: SpeechSynthesisUtterance | null = null

function pickChineseVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices()
  if (!voices || !voices.length) return null
  const zh = voices.filter((v) => /^(zh|cmn)/i.test(v.lang || ''))
  if (!zh.length) return null
  return zh.find((v) => /^zh[-_]cn/i.test(v.lang)) ?? zh.find((v) => /^zh/i.test(v.lang)) ?? zh[0]
}

function refreshVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    speechState.supported = false
    speechState.hasChineseVoice = false
    return
  }
  speechState.supported = true
  speechState.hasChineseVoice = pickChineseVoice() !== null
}

let initialized = false

export function initSpeech(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  speechState.offline = typeof navigator !== 'undefined' && navigator.onLine === false
  refreshVoices()
  if (speechState.supported) {
    try {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices)
    } catch {
      /* 某些旧浏览器不支持事件监听 */
    }
    // 部分浏览器语音列表异步加载，稍后再探测一次
    window.setTimeout(refreshVoices, 400)
  }
  window.addEventListener('offline', () => {
    speechState.offline = true
    stopSpeaking()
  })
  window.addEventListener('online', () => {
    speechState.offline = false
  })
}

/** 是否显示词语/例句朗读按钮 */
export function canSpeak(): boolean {
  return speechState.supported && speechState.hasChineseVoice && !speechState.offline
}

/** 不能朗读时的提示文案；可以朗读时返回空字符串 */
export function speechNote(): string {
  if (!speechState.supported || !speechState.hasChineseVoice) return '此设备暂无中文语音'
  if (speechState.offline) return '当前离线，词语和例句朗读不可用'
  return ''
}

export function stopSpeaking(): void {
  speechState.speakingId = ''
  currentUtterance = null
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
  } catch {
    /* 忽略 */
  }
}

/** 朗读一段中文文本；成功开始返回 true */
export function speakText(id: string, text: string): boolean {
  if (!canSpeak()) return false
  try {
    const synth = window.speechSynthesis
    synth.cancel()
    const u = new SpeechSynthesisUtterance(text)
    const voice = pickChineseVoice()
    if (voice) u.voice = voice
    u.lang = voice?.lang || 'zh-CN'
    u.rate = 0.85
    u.pitch = 1
    u.onend = () => {
      if (speechState.speakingId === id) speechState.speakingId = ''
    }
    u.onerror = () => {
      if (speechState.speakingId === id) speechState.speakingId = ''
    }
    currentUtterance = u
    speechState.speakingId = id
    synth.speak(u)
    return true
  } catch {
    speechState.speakingId = ''
    return false
  }
}

/** 单字音节音频地址 */
export function syllableAudioUrl(audioKey: string): string {
  return assetUrl(`audio/${audioKey}.mp3`)
}

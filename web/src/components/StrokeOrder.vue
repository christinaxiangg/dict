<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type HanziWriterType from 'hanzi-writer'
import { DataError, fetchStrokeData } from '../lib/data'
import { useUiStore } from '../stores/ui'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ char: string; strokes: number }>()

const ui = useUiStore()
const targetEl = ref<HTMLDivElement | null>(null)
const phase = ref<'loading' | 'ready' | 'error'>('loading')
const errorDetail = ref('')
const mode = ref<'idle' | 'play' | 'step' | 'quiz'>('idle')
const stepIndex = ref(0)
const statusText = ref('')
const statusKind = ref<'normal' | 'ok' | 'error'>('normal')
const quizMistakes = ref(0)

let writer: HanziWriterType | null = null
let destroyed = false

const isReducedMotion = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

const stageLabel = computed(() => `“${props.char}”字笔顺画布，共 ${props.strokes} 画。下方按钮可以播放、逐笔演示或跟写练习。`)

function setStatus(text: string, kind: 'normal' | 'ok' | 'error' = 'normal'): void {
  statusText.value = text
  statusKind.value = kind
}

type WriterClass = {
  create: (el: HTMLElement, char: string, options: Record<string, unknown>) => HanziWriterType
}

function createWriter(Writer: WriterClass, data: unknown): void {
  if (!targetEl.value || destroyed) return
  targetEl.value.replaceChildren()
  const reduced = isReducedMotion()
  writer = Writer.create(targetEl.value, props.char, {
    width: 260,
    height: 260,
    padding: 14,
    showCharacter: false,
    showOutline: true,
    strokeColor: '#1f2328',
    outlineColor: '#b9cbc8',
    radicalColor: '#0f6b66',
    highlightColor: '#b23a2b',
    drawingColor: '#0f3f8a',
    drawingWidth: 12,
    strokeAnimationSpeed: reduced ? 1000 : 1,
    delayBetweenStrokes: reduced ? 180 : 520,
    strokeFadeDuration: reduced ? 0 : 250,
    charDataLoader: (_char: string, onLoad: (d: unknown) => void) => {
      onLoad(data)
    },
  })
}

async function load(): Promise<void> {
  phase.value = 'loading'
  errorDetail.value = ''
  mode.value = 'idle'
  stepIndex.value = 0
  setStatus('')
  try {
    const [data, mod] = await Promise.all([fetchStrokeData(props.char), import('hanzi-writer')])
    if (destroyed) return
    await nextTick()
    createWriter(mod.default as unknown as WriterClass, data)
    phase.value = 'ready'
  } catch (err) {
    if (destroyed) return
    phase.value = 'error'
    errorDetail.value = err instanceof DataError && err.kind === 'offline' ? '当前离线，且这个字的笔顺还没有缓存。联网后再试即可。' : '笔顺数据加载失败'
  }
}

function resetToOutline(): void {
  try {
    writer?.cancelQuiz()
    writer?.hideCharacter({ duration: 0 })
    writer?.showOutline({ duration: 0 })
  } catch {
    /* 忽略 */
  }
}

async function play(): Promise<void> {
  if (!writer || phase.value !== 'ready') return
  mode.value = 'play'
  stepIndex.value = 0
  quizMistakes.value = 0
  setStatus('正在播放笔顺…')
  try {
    await writer.animateCharacter({
      onComplete: () => {
        if (destroyed || mode.value !== 'play') return
        mode.value = 'idle'
        setStatus(`播放完毕，共 ${props.strokes} 画。`, 'ok')
      },
    })
  } catch {
    if (mode.value === 'play') {
      mode.value = 'idle'
      setStatus('笔顺动画无法播放，请重试。', 'error')
    }
  }
}

async function step(): Promise<void> {
  if (!writer || phase.value !== 'ready' || mode.value === 'play') return
  try {
    writer.cancelQuiz()
    if (mode.value !== 'step' || stepIndex.value >= props.strokes) {
      resetToOutline()
      stepIndex.value = 0
    }
    mode.value = 'step'
    const current = stepIndex.value
    setStatus(`正在演示第 ${current + 1} 画，共 ${props.strokes} 画。`)
    await writer.animateStroke(current, {
      onComplete: () => {
        if (destroyed || mode.value !== 'step') return
        stepIndex.value = current + 1
        if (stepIndex.value >= props.strokes) {
          setStatus(`最后一笔写完了，共 ${props.strokes} 画。再点一次“逐笔”可以重新开始。`, 'ok')
        } else {
          setStatus(`第 ${current + 1} 画完成，还剩 ${props.strokes - stepIndex.value} 画。继续点“逐笔”。`)
        }
      },
    })
  } catch {
    setStatus('这一笔暂时无法演示，请点“播放”重试。', 'error')
  }
}

function startQuiz(): void {
  if (!writer || phase.value !== 'ready' || mode.value === 'play') return
  if (mode.value === 'quiz') {
    writer.cancelQuiz()
    resetToOutline()
    mode.value = 'idle'
    setStatus('已退出跟写，可以重新选择“播放”“逐笔”或“跟写”。')
    return
  }
  mode.value = 'quiz'
  stepIndex.value = 0
  quizMistakes.value = 0
  setStatus(`跟写模式：请按正确笔顺在田字格里写“${props.char}”，一共 ${props.strokes} 画。`)
  try {
    writer.quiz({
      showHintAfterMisses: 1,
      highlightOnComplete: true,
      onMistake: () => {
        if (destroyed) return
        quizMistakes.value += 1
        setStatus(`这一笔不对，再试一次。提示：红线标出了正确的下一笔。（第 ${quizMistakes.value} 次提醒）`, 'error')
      },
      onCorrectStroke: (strokeData) => {
        if (destroyed) return
        const done = strokeData.strokeNum + 1
        setStatus(`写对了！已完成 ${done} / ${props.strokes} 画。`, 'ok')
      },
      onComplete: (summary) => {
        if (destroyed) return
        const mistakes = summary?.totalMistakes ?? quizMistakes.value
        mode.value = 'idle'
        stepIndex.value = props.strokes
        if (mistakes === 0) {
          setStatus(`太棒了！一笔不错，写完了“${props.char}”。`, 'ok')
        } else {
          setStatus(`写完了“${props.char}”！一共提醒了 ${mistakes} 次，可以再练一次。`, 'ok')
        }
      },
    })
  } catch {
    mode.value = 'idle'
    setStatus('跟写模式暂时无法开始，请重试。', 'error')
  }
}

function skipStroke(): void {
  if (!writer || mode.value !== 'quiz') return
  try {
    writer.skipQuizStroke()
    ui.showToast('已跳过这一笔')
  } catch {
    /* 忽略 */
  }
}

onMounted(() => {
  load()
})

onBeforeUnmount(() => {
  destroyed = true
  try {
    writer?.cancelQuiz()
  } catch {
    /* 忽略 */
  }
  writer = null
  targetEl.value?.replaceChildren()
})
</script>

<template>
  <div class="card stroke-card">
    <div
      class="stroke-stage"
      role="group"
      :aria-label="`“${char}”字笔顺演示区`"
    >
      <div
        v-show="phase === 'ready'"
        ref="targetEl"
        class="stroke-stage__target"
        :aria-describedby="`stroke-desc-${char}`"
        :aria-label="`“${char}”字笔顺画布`"
        role="img"
      ></div>
      <div v-if="phase === 'loading'" class="stroke-placeholder" aria-hidden="true">
        <div class="skeleton" style="width: 180px; height: 180px; border-radius: 20px"></div>
      </div>
      <div v-else-if="phase === 'error'" class="stroke-placeholder" role="alert">
        <div>
          <p style="font-weight: 700; color: var(--ink)">笔顺数据加载失败</p>
          <p v-if="errorDetail" style="margin-top: 4px; font-size: 14px">{{ errorDetail }}</p>
          <button type="button" class="btn btn-ghost btn-sm" style="margin-top: 10px" @click="load">
            <AppIcon name="refresh" :size="16" />
            重试
          </button>
        </div>
      </div>
    </div>

    <p :id="`stroke-desc-${char}`" class="sr-only">{{ stageLabel }}</p>

    <div class="stroke-actions" role="group" aria-label="笔顺操作">
      <button
        type="button"
        class="btn btn-primary btn-sm"
        :class="{ 'is-active': mode === 'play' }"
        :disabled="phase !== 'ready' || mode === 'play'"
        :aria-pressed="mode === 'play'"
        @click="play"
      >
        <AppIcon name="play" :size="18" />
        播放
      </button>
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        :class="{ 'is-active': mode === 'step' }"
        :disabled="phase !== 'ready' || mode === 'play'"
        :aria-pressed="mode === 'step'"
        @click="step"
      >
        <AppIcon name="step" :size="18" />
        逐笔{{ mode === 'step' && stepIndex > 0 && stepIndex < strokes ? ` ${stepIndex}/${strokes}` : '' }}
      </button>
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        :class="{ 'is-active': mode === 'quiz' }"
        :disabled="phase !== 'ready' || mode === 'play'"
        :aria-pressed="mode === 'quiz'"
        @click="startQuiz"
      >
        <AppIcon name="pen" :size="18" />
        {{ mode === 'quiz' ? '退出跟写' : '跟写' }}
      </button>
      <button v-if="mode === 'quiz'" type="button" class="btn btn-ghost btn-sm" @click="skipStroke">跳过这一笔</button>
    </div>

    <p
      class="stroke-status"
      :class="{ 'is-error': statusKind === 'error', 'is-ok': statusKind === 'ok' }"
      role="status"
      aria-live="polite"
    >
      {{ statusText || (phase === 'ready' ? '选择“播放”“逐笔”或“跟写”开始练习。' : '正在加载笔顺数据…') }}
    </p>
  </div>
</template>

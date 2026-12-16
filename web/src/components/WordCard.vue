<script setup lang="ts">
import { computed } from 'vue'
import type { WordEntry } from '../lib/data'
import { canSpeak, speechState, speakText, stopSpeaking } from '../lib/audio'
import { levelLabel } from '../lib/labels'
import HanziText from './HanziText.vue'
import AppIcon from './AppIcon.vue'
import SpeechNote from './SpeechNote.vue'

const props = defineProps<{ word: WordEntry }>()

const wordSpeechId = computed(() => `word:${props.word.w}`)
const speakingWord = computed(() => speechState.speakingId === wordSpeechId.value)

function speakWord(): void {
  if (speakingWord.value) {
    stopSpeaking()
    return
  }
  speakText(wordSpeechId.value, props.word.w)
}

function speakExample(index: number): void {
  const id = `ex:${props.word.w}:${index}`
  if (speechState.speakingId === id) {
    stopSpeaking()
    return
  }
  speakText(id, props.word.ex[index].t)
}

function exampleSpeaking(index: number): boolean {
  return speechState.speakingId === `ex:${props.word.w}:${index}`
}
</script>

<template>
  <section class="card word-card" aria-label="词语卡片">
    <div class="word-card__head">
      <div class="word-card__main">
        <div class="word-card__word">
          <HanziText :item="{ t: word.w, py: word.py }" />
        </div>
        <div class="word-card__meta">
          <span class="badge badge--level" :class="`lv-${word.lv}`">{{ levelLabel(word.lv) }}</span>
          <span class="badge">{{ word.src === 'vocab' ? '大纲词汇' : '字典词语' }}</span>
          <span v-if="word.pos" class="badge">词性：{{ word.pos }}</span>
        </div>
      </div>
      <button
        v-if="canSpeak()"
        type="button"
        class="btn btn-soft btn-sm word-card__speak"
        :class="{ 'is-speaking': speakingWord }"
        :aria-label="speakingWord ? `正在读词语：${word.w}，点击停止` : `朗读词语：${word.w}`"
        @click="speakWord"
      >
        <AppIcon name="speaker" :size="18" />
        {{ speakingWord ? '正在读' : '朗读' }}
      </button>
    </div>

    <div v-if="word.ex.length" class="word-card__examples">
      <div class="word-card__examples-title">例句</div>
      <ul class="sentence-list">
        <li v-for="(ex, i) in word.ex" :key="i" class="sentence-row">
          <HanziText class="sentence-row__text" :item="ex" />
          <button
            v-if="canSpeak()"
            type="button"
            class="sentence-row__speak"
            :class="{ 'is-speaking': exampleSpeaking(i) }"
            :aria-label="exampleSpeaking(i) ? `正在读例句：${ex.t}，点击停止` : `朗读例句：${ex.t}`"
            @click="speakExample(i)"
          >
            <AppIcon name="speaker" :size="16" />
            {{ exampleSpeaking(i) ? '正在读' : '朗读' }}
          </button>
        </li>
      </ul>
    </div>
    <p v-else class="word-card__empty">词表里暂时没有这个词的例句，可以先看看组成字的释义。</p>
    <SpeechNote />
  </section>
</template>

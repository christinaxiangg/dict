<script setup lang="ts">
import AppIcon from './AppIcon.vue'

withDefaults(
  defineProps<{
    title?: string
    desc?: string
    retryLabel?: string
    showRetry?: boolean
    retryText?: string
  }>(),
  {
    title: '加载失败，请刷新重试',
    desc: '',
    retryLabel: '重试',
    showRetry: true,
    retryText: '',
  },
)

defineEmits<{ (e: 'retry'): void }>()
</script>

<template>
  <div class="error-card" role="alert">
    <div class="error-card__icon" aria-hidden="true">
      <AppIcon name="warning" :size="28" />
    </div>
    <p class="error-card__title">{{ title }}</p>
    <p v-if="desc || retryText" class="error-card__desc">{{ desc || retryText }}</p>
    <div v-if="showRetry || $slots.actions" class="error-card__actions">
      <button v-if="showRetry" type="button" class="btn btn-primary" @click="$emit('retry')">
        <AppIcon name="refresh" :size="18" />
        {{ retryLabel }}
      </button>
      <slot name="actions"></slot>
    </div>
  </div>
</template>

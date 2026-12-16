<script setup lang="ts">
import AppIcon from './AppIcon.vue'

withDefaults(defineProps<{ title: string; desc?: string; icon?: string }>(), { desc: '', icon: 'book' })
</script>

<template>
  <div class="empty-card">
    <div class="empty-card__icon" aria-hidden="true">
      <AppIcon :name="icon" :size="28" />
    </div>
    <p class="empty-card__title">{{ title }}</p>
    <p v-if="desc" class="empty-card__desc">{{ desc }}</p>
    <div v-if="$slots.default" class="empty-card__actions">
      <slot></slot>
    </div>
  </div>
</template>

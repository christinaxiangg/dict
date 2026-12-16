<script setup lang="ts">
import { computed } from 'vue'
import { speechNote } from '../lib/audio'
import AppIcon from './AppIcon.vue'

const note = computed(() => speechNote())
</script>

<template>
  <p v-if="note" class="speech-note" role="note">
    <AppIcon name="info" :size="16" />
    <span>{{ note }}</span>
  </p>
</template>

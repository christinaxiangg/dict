<script setup lang="ts">
import { onMounted } from 'vue'
import EmptyCard from '../components/EmptyCard.vue'

onMounted(() => {
  document.title = '页面不存在 · 汉字小字典'
})
</script>

<template>
  <div class="page">
    <EmptyCard icon="search" title="没有这个页面" desc="网址可能写错了，或者页面已经搬走。可以回首页重新开始，或者直接查一个字。">
      <router-link class="btn btn-primary" to="/">回首页</router-link>
      <router-link class="btn btn-ghost" to="/search">去查字</router-link>
    </EmptyCard>
  </div>
</template>

import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import HomePage from './pages/HomePage.vue'

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: HomePage, meta: { title: '首页' } },
  { path: '/search', name: 'search', component: () => import('./pages/SearchPage.vue'), meta: { title: '搜索' } },
  { path: '/char/:char', name: 'char', component: () => import('./pages/CharPage.vue'), meta: { title: '单字' } },
  { path: '/level/:level', name: 'level', component: () => import('./pages/LevelPage.vue'), meta: { title: '分级' } },
  { path: '/radical', name: 'radicals', component: () => import('./pages/RadicalsPage.vue'), meta: { title: '部首' } },
  {
    path: '/radical/:radical',
    name: 'radical',
    component: () => import('./pages/RadicalDetailPage.vue'),
    meta: { title: '部首' },
  },
  { path: '/saved', name: 'saved', component: () => import('./pages/SavedPage.vue'), meta: { title: '收藏' } },
  { path: '/review', name: 'review', component: () => import('./pages/ReviewPage.vue'), meta: { title: '本地审核' } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('./pages/NotFoundPage.vue'), meta: { title: '页面不存在' } },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.path === from.path) return false
    return { top: 0 }
  },
})

router.afterEach((to) => {
  const title = typeof to.meta.title === 'string' ? to.meta.title : ''
  document.title = title && title !== '首页' ? `${title} · 汉字小字典` : '汉字小字典 — 查字、听音、看笔顺'
})

export default router

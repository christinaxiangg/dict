import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { registerSW } from 'virtual:pwa-register'
import App from './App.vue'
import router from './router'
import './styles/main.css'
import { initSpeech } from './lib/audio'

initSpeech()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')

// 离线支持：Service Worker 自动更新并在首次缓存完成后生效
registerSW({ immediate: true })

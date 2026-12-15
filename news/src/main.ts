import './assets/landing.css'
import './assets/auth.css'

import { createApp } from 'vue'
import App from './App.vue'

/** The server home is already on screen; let its cover paint before Vue takes the main thread. */
const coverPainted = () => {
  const img = document.querySelector<HTMLImageElement>('#news-ssr .spotlight img')
  if (!img || img.complete) return Promise.resolve()
  return Promise.race([
    img.decode().catch(() => undefined),
    new Promise((resolve) => window.setTimeout(resolve, 2500)),
  ]).then(() => new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))))
}

void coverPainted().then(() => createApp(App).mount('#app'))

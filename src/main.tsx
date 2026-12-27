import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import './styles/app.css'
import { App } from './ui/App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('./sw.js').catch(() => {})
  navigator.serviceWorker.controller?.postMessage(import.meta.url)
}
// handle for the browser tests
if (import.meta.env.DEV) void Promise.all([import('./ui/store'), import('./audio/player')]).then(([store, { player }]) => Object.assign(window, { nz: { ...store, player } }))

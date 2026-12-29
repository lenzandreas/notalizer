/** Start of the app. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import './styles/app.css'
import { warmUp } from './render/client'
import { App } from './ui/App'

warmUp()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // looking for a new version and storing it can wait until the score is there
  const register = () => void navigator.serviceWorker.register('./sw.js').catch(() => {})
  if (typeof requestIdleCallback === 'function') requestIdleCallback(register, { timeout: 4000 })
  else setTimeout(register, 2000)
  navigator.serviceWorker.controller?.postMessage(import.meta.url)
}
// handle for trying things out in the console
if (import.meta.env.DEV) void Promise.all([import('./ui/store'), import('./audio/player')]).then(([store, { player }]) => Object.assign(window, { nz: { ...store, player } }))

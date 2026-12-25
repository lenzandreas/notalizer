// Service worker. The build puts VERSION and FILES (the files of this version) in front.
const APP = `notalizer-app-${VERSION}`
// sounds, models and fonts keep their names between versions
const DATA = 'notalizer-data-1'
const HOME = new URL('./', self.registration.scope).href

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const app = await caches.open(APP)
      await app.addAll(['./', ...FILES.filter((f) => f !== 'index.html')].map((f) => new Request(f, { cache: 'no-cache' })))
      const data = await caches.open(DATA)
      for (const f of ['sounds/notalizer.sf3', 'sounds/spessasynth_processor.min.js', 'fonts/NotalizerText-Regular.ttf', 'fonts/NotalizerText-Bold.ttf', 'fonts/NotalizerText-Italic.ttf']) if (!(await data.match(f))) await data.add(f)
    })(),
  )
})
// a new version takes over once all windows of the old one are closed, so that no window loses its files
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('notalizer-') && k !== APP && k !== DATA) await caches.delete(k)
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  if (request.method !== 'GET' || !url.href.startsWith(HOME) || request.headers.has('range')) return
  const path = url.href.slice(HOME.length).split(/[?#]/)[0]
  if (path === '' || path === 'index.html') return void e.respondWith(caches.match(HOME, { cacheName: APP }).then((r) => r ?? fetch(request)))
  if (path.startsWith('assets/')) return void e.respondWith(stored(request, APP))
  if (/^(sounds|models|fonts|ocr)\//.test(path)) e.respondWith(stored(request, DATA, e))
})
async function stored(request, name, refresh) {
  const cache = await caches.open(name)
  const old = await cache.match(request, { ignoreVary: true })
  const load = async () => {
    const r = await fetch(request)
    if (r.ok && r.status === 200) await cache.put(request, r.clone())
    return r
  }
  if (!old) return load()
  // look for a newer file in the background; the browser asks the server only when its own copy is stale
  if (refresh) refresh.waitUntil(load().catch(() => {}))
  return old
}

// Service worker. The build puts VERSION and FILES (the files of this version) in front.
const APP = `notalizer-app-${VERSION}`
// sounds, models and fonts keep their names between versions
const DATA = 'notalizer-data-1'
// what another app has shared with this one, until the page has picked it up
const SHARED = 'notalizer-shared'
const HOME = new URL('./', self.registration.scope).href

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const app = await caches.open(APP)
      await Promise.all(
        ['./', ...FILES.filter((f) => f !== 'index.html')].map(async (f) => {
          // the name of an asset changes with its content, so what an older version has stored can be used again
          const old = f.startsWith('assets/') && (await caches.match(f, { ignoreVary: true }))
          if (old) await app.put(f, old)
          else await app.add(new Request(f, { cache: f.startsWith('assets/') ? 'default' : 'no-cache' }))
        }),
      )
      const data = await caches.open(DATA)
      for (const f of ['sounds/notalizer.sf3', 'sounds/spessasynth_processor.min.js', 'fonts/NotalizerText-Regular.ttf', 'fonts/NotalizerText-Bold.ttf', 'fonts/NotalizerText-Italic.ttf']) if (!(await data.match(f))) await data.add(f)
      await self.skipWaiting()
    })(),
  )
})
// a new version takes over at once, so that loading the page again is enough to get it: on phones, windows are hardly ever closed
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
// windows of an older version still find their files in its cache; it goes once a window of this version (which tells its script) is the only one
self.addEventListener('message', (e) => {
  if (!FILES.some((f) => HOME + f === e.data)) return
  e.waitUntil(
    (async () => {
      if ((await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).length > 1) return
      for (const k of await caches.keys()) if (k.startsWith('notalizer-') && k !== APP && k !== DATA && k !== SHARED) await caches.delete(k)
    })(),
  )
})
self.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  if (request.method === 'POST' && url.href.split(/[?#]/)[0] === HOME + 'share') return void e.respondWith(shared(request))
  if (request.method !== 'GET' || !url.href.startsWith(HOME) || request.headers.has('range')) return
  const path = url.href.slice(HOME.length).split(/[?#]/)[0]
  if (path === '' || path === 'index.html') return void e.respondWith(caches.match(HOME, { cacheName: APP }).then((r) => (r ? isolated(r) : fetch(request))))
  if (path.startsWith('assets/')) return void e.respondWith(stored(request, APP).then((r) => (/\.m?js$/.test(path) ? isolated(r) : r)))
  if (/^(sounds|models|fonts|ocr)\//.test(path)) e.respondWith(stored(request, DATA, e))
})
/** Lets the audio analysis use several threads, in browsers that know this header, from the second visit on. Embedded pages such as YouTube are not affected. */
function isolated(r) {
  const headers = new Headers(r.headers)
  headers.set('Document-Isolation-Policy', 'isolate-and-credentialless')
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers })
}
async function shared(request) {
  try {
    const form = await request.formData()
    const cache = await caches.open(SHARED)
    const file = form.get('file')
    if (file instanceof File && file.size) await cache.put('file', new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-name': encodeURIComponent(file.name) } }))
    else await cache.put('link', new Response([form.get('url'), form.get('text'), form.get('title')].filter(Boolean).join(' ')))
  } catch {
    // the app opens without it
  }
  return Response.redirect(HOME + '?shared', 303)
}
async function stored(request, name, refresh) {
  const cache = await caches.open(name)
  // the names of the app's files differ between versions, so any cache may answer
  const old = await (name === APP ? caches : cache).match(request, { ignoreVary: true })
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

/** Opens what another app has shared with the installed app; the service worker has put it aside. */
import { openAny } from './actions'
import * as S from './store'
import { videoId } from './youtube'

const CACHE = 'notalizer-shared'
/** The YouTube link in a shared text such as "Title https://youtu.be/…" */
export const linkIn = (text: string) => text.split(/\s+/).find((w) => /^https?:/.test(w) && videoId(w))

export async function takeShared() {
  const q = new URLSearchParams(location.search)
  if (!q.has('shared')) return
  history.replaceState(null, '', location.pathname)
  const cache = await caches.open(CACHE)
  const [file, link] = [await cache.match('file'), await cache.match('link')]
  if (file) {
    const name = decodeURIComponent(file.headers.get('x-name') ?? '') || 'Shared file'
    const f = new File([await file.blob()], name, { type: file.headers.get('content-type') ?? '' })
    await caches.delete(CACHE)
    return openAny(f)
  }
  const text = (await link?.text()) ?? ''
  await caches.delete(CACHE)
  const url = linkIn(text)
  if (url) S.set({ dialog: 'song', songLink: url })
  else S.toast(text ? 'What you shared is neither a YouTube link nor a file that can be opened.' : 'Nothing arrived from the other app. Please share it again.', true)
}
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  S.set({ install: () => void (e as Event & { prompt(): Promise<unknown> }).prompt().then(() => S.set({ install: undefined })) })
})
addEventListener('appinstalled', () => S.set({ install: undefined }))

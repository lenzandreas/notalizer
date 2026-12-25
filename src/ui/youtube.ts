/** Talks to an embedded YouTube player through its message interface; no script from YouTube is loaded into this page. */
export function videoId(text: string): string | undefined {
  const t = text.trim()
  if (/^[\w-]{11}$/.test(t)) return t
  try {
    const u = new URL(/^https?:/.test(t) ? t : 'https://' + t)
    if (!/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(u.hostname)) return
    const id = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1).split('/')[0] : (u.searchParams.get('v') ?? /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname)?.[1])
    return id && /^[\w-]{11}$/.test(id) ? id : undefined
  } catch {
    return
  }
}
const ORIGIN = 'https://www.youtube.com'
export const embedUrl = (id: string) => `${ORIGIN}/embed/${id}?enablejsapi=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}`

export interface VideoInfo {
  time: number
  duration: number
  /** 1 playing, 2 paused, 3 buffering, 0 ended, -1 not started */
  state: number
  title: string
  error?: number
}
export class Video {
  info: VideoInfo = { time: 0, duration: 0, state: -1, title: '' }
  onInfo: () => void = () => {}
  private hello = 0
  constructor(private frame: HTMLIFrameElement) {
    addEventListener('message', this.listen)
    // repeated until the player answers
    this.hello = window.setInterval(() => this.post({ event: 'listening', id: 1, channel: 'widget' }), 250)
  }
  private post(m: object) {
    this.frame.contentWindow?.postMessage(JSON.stringify(m), ORIGIN)
  }
  private listen = (e: MessageEvent) => {
    if (e.origin !== ORIGIN || e.source !== this.frame.contentWindow || typeof e.data !== 'string') return
    let d: { event?: string; info?: unknown }
    try {
      d = JSON.parse(e.data)
    } catch {
      return
    }
    if (d.event === 'onError') this.info.error = Number(d.info)
    if (d.event === 'onStateChange') this.info.state = Number(d.info)
    if ((d.event === 'infoDelivery' || d.event === 'initialDelivery') && d.info) {
      const i = d.info as { currentTime?: number; duration?: number; playerState?: number; videoData?: { title?: string } }
      if (i.currentTime !== undefined) this.info.time = i.currentTime
      if (i.duration) this.info.duration = i.duration
      if (i.playerState !== undefined) this.info.state = i.playerState
      if (i.videoData?.title) this.info.title = i.videoData.title
    }
    if (this.info.title || this.info.error) clearInterval(this.hello)
    this.onInfo()
  }
  command(func: 'playVideo' | 'pauseVideo' | 'seekTo' | 'setPlaybackRate' | 'unMute' | 'setVolume', args: unknown[] = []) {
    this.post({ event: 'command', func, args, id: 1, channel: 'widget' })
  }
  close() {
    clearInterval(this.hello)
    removeEventListener('message', this.listen)
  }
}

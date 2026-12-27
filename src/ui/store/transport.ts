/** Playing the score. */
import { player } from '../../audio/player'
import { set, state, toast, type State } from './state'

export function syncLoop() {
  const tl = player.timeline
  const l = state.loop
  if (!l || !tl) return player.setOptions({ loop: undefined })
  const a = tl.slots.find((s) => s.m === l[0])
  const b = tl.slots.find((s) => s.m === l[1] && s.t >= (a?.t ?? 0))
  player.setOptions({ loop: a && b ? [a.t, b.t + b.dur] : undefined })
}
export async function togglePlay() {
  if (state.playing) {
    player.pause()
    return set({ playing: false })
  }
  if (state.loading !== undefined) return
  try {
    if (!player.ctx) set({ loading: 0 })
    player.setScore(state.score)
    await player.ready((x) => set({ loading: x }))
    set({ loading: undefined })
    player.setOptions({ speed: state.speed, metronome: state.metronome, countIn: state.countIn, trainer: state.trainer })
    syncLoop()
    player.onEnd = () => set({ playing: false })
    player.onSpeed = (speed) => set({ speed })
    await player.play(player.position())
    set({ playing: true, entry: undefined })
  } catch (e) {
    set({ loading: undefined, playing: false })
    toast(e instanceof Error ? e.message : 'Playback could not be started.', true)
  }
}
export function stop() {
  player.pause()
  player.seek(0)
  set({ playing: false })
}
export function practice(o: Partial<Pick<State, 'speed' | 'metronome' | 'countIn' | 'trainer' | 'loop'>>) {
  set(o)
  const { loop: _loop, ...rest } = o

  if (Object.keys(rest).length) player.setOptions(rest)
  if ('loop' in o) syncLoop()
}

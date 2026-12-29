/** Lists to choose from that several panels and dialogs share. */
import { pickups } from '../../model/duration'
import { keyName } from '../../model/pitch'
import { INSTRUMENTS } from '../../model/score'
import type { Meter } from '../../model/types'

const KEYS = (minor: boolean) => Array.from({ length: 15 }, (_, i) => ({ fifths: i - 7, minor }))
const METERS = ['4/4', '3/4', '2/4', '6/8', '2/2', '3/8', '5/4', '7/8', '9/8', '12/8']

export function KeySelect({ value, set, none }: { value?: { fifths: number; minor?: boolean }; set: (k?: { fifths: number; minor: boolean }) => void; none?: string }) {
  return (
    <select
      value={value ? `${value.fifths}${value.minor ? 'm' : ''}` : ''}
      onChange={(e) => {
        const v = e.target.value
        set(v ? { fifths: parseInt(v), minor: v.endsWith('m') } : undefined)
      }}
    >
      {none && <option value="">{none}</option>}
      {[false, true].map((m) => (
        <optgroup key={String(m)} label={m ? 'Minor' : 'Major'}>
          {KEYS(m).map((k) => (
            <option key={k.fifths} value={`${k.fifths}${m ? 'm' : ''}`}>
              {keyName(k.fifths, m)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}
export function MeterSelect({ value, set, none }: { value?: string; set: (m?: { beats: number; unit: number }) => void; none?: string }) {
  const list = value && !METERS.includes(value) ? [value, ...METERS] : METERS
  return (
    <select
      value={value ?? ''}
      onChange={(e) => {
        const [beats, unit] = e.target.value.split('/').map(Number)
        set(e.target.value ? { beats, unit } : undefined)
      }}
    >
      {none && <option value="">{none}</option>}
      {list.map((m) => (
        <option key={m}>{m}</option>
      ))}
    </select>
  )
}
export function PickupSelect({ meter, value, set }: { meter: Meter; value?: number; set: (ticks?: number) => void }) {
  return (
    <select value={value ?? ''} onChange={(e) => set(Number(e.target.value) || undefined)}>
      <option value="">None</option>
      {pickups(meter, value).map(({ ticks, name }) => (
        <option key={ticks} value={ticks}>
          {name}
        </option>
      ))}
    </select>
  )
}

const GROUPS = [...new Set(INSTRUMENTS.map((i) => i.group))]
export function InstrumentOptions() {
  return GROUPS.map((g) => (
    <optgroup key={g} label={g}>
      {INSTRUMENTS.filter((i) => i.group === g).map((i) => (
        <option key={i.name}>{i.name}</option>
      ))}
    </optgroup>
  ))
}

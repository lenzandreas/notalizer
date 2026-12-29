/** Small parts of the interface that are used everywhere: buttons, menus, fields, dialogs. */
import { Component, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'
import type { Keys } from './shortcuts'

/** Seconds as minutes and seconds */
export const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
/** Size of a file */
export const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} kB` : `${(n / 1e6).toFixed(1)} MB`)

const SHOWN: Partial<Record<Keys, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  'Ctrl+ArrowUp': 'Ctrl+↑',
  'Ctrl+ArrowDown': 'Ctrl+↓',
  '-': '−',
  'Ctrl+-': 'Ctrl −',
  'Ctrl++': 'Ctrl +',
  Escape: 'Esc',
}
/** A key as people read it */
export const keyName = (keys: Keys) => SHOWN[keys] ?? keys
export const Kbd = ({ keys }: { keys: Keys }) => <kbd>{keyName(keys).replace('+', ' ')}</kbd>

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; tip?: string; keys?: Keys }
/** A button; `tip` is its tooltip and its name, `keys` the key that does the same. */
export function Btn({ on, tip, keys, className = '', ...p }: BtnProps) {
  const name = tip && typeof p.children !== 'string' ? tip.replace(/ \(.*\)$/, '') : undefined
  return <button type="button" className={`btn ${className}`} aria-pressed={on} title={keys ? `${tip} (${keyName(keys)})` : tip} aria-label={name} {...p} />
}
/** Whether the window is like this now, as in the style sheet */
export function useMedia(query: string): boolean {
  const list = useMemo(() => matchMedia(query), [query])
  return useSyncExternalStore(
    (changed) => {
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => list.matches,
  )
}
/** Zooming with Ctrl and the wheel, or by pinching a touchpad; React's own handler could not keep the browser from zooming too. */
export function useZoomWheel(ref: RefObject<HTMLElement | null>, zoom: (by: number) => void) {
  const latest = useRef(zoom)
  useEffect(() => {
    latest.current = zoom
  })
  useEffect(() => {
    const el = ref.current
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      latest.current(Math.exp(-e.deltaY * 0.002))
    }
    el?.addEventListener('wheel', wheel, { passive: false })
    return () => el?.removeEventListener('wheel', wheel)
  }, [ref])
}
/** Marks a bar that is wider than the window with the sides on which there is more of it; the wheel moves it sideways. */
export function useMoreSides(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current!
    const mark = () => {
      el.toggleAttribute('data-more-left', el.scrollLeft > 1)
      el.toggleAttribute('data-more-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
    }
    const wheel = (e: WheelEvent) => {
      if (!e.deltaX && !e.ctrlKey) el.scrollLeft += e.deltaY
    }
    // buttons come and go, and their font loads later
    const size = new ResizeObserver(mark)
    const watch = () => [el, ...el.children].forEach((x) => size.observe(x))
    const list = new MutationObserver(watch)
    watch()
    list.observe(el, { childList: true })
    el.addEventListener('scroll', mark, { passive: true })
    el.addEventListener('wheel', wheel, { passive: true })
    return () => {
      size.disconnect()
      list.disconnect()
      el.removeEventListener('scroll', mark)
      el.removeEventListener('wheel', wheel)
    }
  }, [ref])
}
/** Keeps an error in one part of the page from emptying all of it. */
export class Guard extends Component<{ children: ReactNode }, { error?: unknown }> {
  state: { error?: unknown } = {}
  static getDerivedStateFromError = (error: unknown) => ({ error })
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="broken" role="alert">
        <p>Something went wrong here. Your score is not affected.</p>
        <Btn className="labelled" onClick={() => this.setState({ error: undefined })}>
          Try again
        </Btn>
      </div>
    )
  }
}
export function pickFile(accept: string, done: (f: File) => void) {
  const i = document.createElement('input')
  i.type = 'file'
  i.accept = accept
  i.onchange = () => i.files?.[0] && done(i.files[0])
  i.click()
}
export function Field({ label, children, row }: { label: string; children: ReactNode; row?: boolean }) {
  return (
    <label className={row ? 'field row' : 'field'}>
      <span>{label}</span>
      {children}
    </label>
  )
}
export function Switch({ label, on, set }: { label: string; on: boolean; set: (x: boolean) => void }) {
  return (
    <label className="field row switch">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} />
    </label>
  )
}
/** A line of buttons with its name in front, laid out like a field */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field row" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="line wrap">{children}</div>
    </div>
  )
}
interface SlideProps {
  label: string
  value: number
  set: (n: number) => void
  min: number
  max: number
  step?: number
  unit: string
}
/** A slider with its value next to it */
export function Slide({ label, value, set, unit, ...range }: SlideProps) {
  return (
    <Field label={label} row>
      <span className="line slide">
        <input type="range" aria-label={label} aria-valuetext={`${value} ${unit}`} {...range} value={value} onChange={(e) => set(Number(e.target.value))} />
        <output>
          {value} {unit}
        </output>
      </span>
    </Field>
  )
}
/** Text input that writes through immediately but keeps odd intermediate values local. */
export function Num({ value, set, min, max, step = 1, label }: { value: number; set: (n: number) => void; min: number; max: number; step?: number; label: string }) {
  const [t, setT] = useState(String(value))
  useEffect(() => setT(String(value)), [value])
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={t}
      onChange={(e) => {
        setT(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value && n >= min && n <= max) set(n)
      }}
      onBlur={() => setT(String(value))}
    />
  )
}
export function Seg<T extends string | number>({ value, set, items, label }: { value: T; set: (x: T) => void; items: [T, ReactNode, string?][]; label: string }) {
  const name = useId()
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {items.map(([v, l, tip]) => (
        <label key={v} title={tip}>
          <input type="radio" name={name} aria-label={tip} checked={v === value} onChange={() => set(v)} />
          <span>{l}</span>
        </label>
      ))}
    </div>
  )
}
/** Button with a small menu of further buttons. */
export function Menu({ tip, face, children, disabled, labelled }: { tip: string; face: ReactNode; children: ReactNode; disabled?: boolean; labelled?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number }>()
  const ref = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!at) return
    const el = ref.current!
    const r = el.getBoundingClientRect()
    if (r.right > innerWidth - 8) el.style.left = `${Math.max(8, innerWidth - r.width - 8)}px`
    const off = (e: PointerEvent) => !el.contains(e.target as Node) && !btn.current!.contains(e.target as Node) && setAt(undefined)
    // the score would take the keys that move in the menu, and change notes with them
    const key = (e: KeyboardEvent) => {
      const inside = el.contains(document.activeElement)
      if (e.key === 'Escape') {
        setAt(undefined)
        btn.current?.focus()
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        const items = [...el.querySelectorAll<HTMLElement>('button:not(:disabled)')]
        const i = items.indexOf(document.activeElement as HTMLElement)
        const to = e.key === 'Home' ? 0 : e.key === 'End' ? -1 : e.key === 'ArrowDown' ? (i + 1) % items.length : Math.max(i, 0) - 1
        items.at(to)?.focus()
        e.preventDefault()
      } else if (!inside || (e.key !== ' ' && e.key !== 'Enter')) {
        // any other key does what it always does, and the menu gives way
        if (!['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Enter', ' '].includes(e.key)) setAt(undefined)
        return
      }
      e.stopPropagation()
    }
    // it stands where its button was
    const away = () => setAt(undefined)
    const bar = btn.current!.parentElement!
    addEventListener('pointerdown', off, true)
    addEventListener('keydown', key, true)
    addEventListener('resize', away)
    bar.addEventListener('scroll', away)
    return () => {
      removeEventListener('pointerdown', off, true)
      removeEventListener('keydown', key, true)
      removeEventListener('resize', away)
      bar.removeEventListener('scroll', away)
    }
  }, [at])
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={labelled ? 'btn labelled' : 'btn'}
        title={tip}
        aria-label={tip}
        aria-expanded={!!at}
        disabled={disabled}
        onClick={() => {
          const r = btn.current!.getBoundingClientRect()
          setAt(at ? undefined : { x: r.left, y: r.bottom + 6 })
        }}
      >
        {face}
      </button>
      {at && (
        <div ref={ref} className="menu" style={{ left: at.x, top: at.y }} onClick={() => setAt(undefined)}>
          {children}
        </div>
      )}
    </>
  )
}
export function Modal({ title, close, children, wide, foot }: { title: string; close: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    const wanted = d.contains(document.activeElement) ? (document.activeElement as HTMLElement) : d.querySelector<HTMLElement>('.sheet')!
    if (!d.open) d.showModal()
    wanted.focus()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'modal wide' : 'modal'}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        close()
      }}
      onPointerDown={(e) => e.target === e.currentTarget && close()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="sheet" tabIndex={-1}>
        <header>
          <h2>{title}</h2>
          <Btn tip="Close" onClick={close}>
            <X />
          </Btn>
        </header>
        <div className="body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </dialog>
  )
}

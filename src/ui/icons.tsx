/** Icons for music. */
import type { Base } from '../model/types'

const Svg = ({ children, label }: { children: React.ReactNode; label?: string }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" aria-hidden={!label} strokeLinecap="round">
    {children}
  </svg>
)
const flag = (n: number) => Array.from({ length: n }, (_, i) => <path key={i} strokeWidth="1.7" d={`M14 ${3.6 + i * 3.4} c.4 2.4 4 2.6 3.6 6`} />)
/** Note values; drawn here so that they match the line weight of the other icons. */
export function NoteIcon({ base }: { base: Base }) {
  if (base === 1) return <Svg><ellipse cx="12" cy="13" rx="5" ry="3.3" strokeWidth="2" /></Svg>
  const flags = { 2: 0, 4: 0, 8: 1, 16: 2, 32: 3, 64: 4 }[base]
  return (
    <Svg>
      <ellipse cx="10.4" cy="18.4" rx="3.7" ry="2.7" transform="rotate(-20 10.4 18.4)" fill={base > 2 ? 'currentColor' : 'none'} strokeWidth={base > 2 ? 0.6 : 1.7} />
      <path d="M14 17.4V3.6" strokeWidth="1.6" />
      {flag(flags)}
    </Svg>
  )
}
/** A note that moves up or down while its place stays */
export const RepitchIcon = () => (
  <Svg>
    <ellipse cx="8" cy="17.5" rx="3.7" ry="2.7" transform="rotate(-20 8 17.5)" fill="currentColor" strokeWidth=".6" />
    <path d="M11.6 16.500V4" strokeWidth="1.6" />
    <path d="M18.5 5v14M16 7.500L18.5 5 21 7.500M16 16.500l2.5 2.5 2.5-2.5" strokeWidth="1.7" strokeLinejoin="round" />
  </Svg>
)
/** A gap is opened and what follows moves on */
export const InsertIcon = () => (
  <Svg>
    <path d="M6 4v16" strokeWidth="2" />
    <path d="M11 12h9M16.500 8l4 4-4 4" strokeWidth="1.8" strokeLinejoin="round" />
  </Svg>
)
export const GraceIcon = () => (
  <Svg>
    <ellipse cx="6" cy="17.5" rx="2.5" ry="1.8" transform="rotate(-20 6 17.5)" fill="currentColor" strokeWidth=".6" />
    <path d="M8.4 16.800V8c.300 1.7 2.6 1.9 2.3 4.300M5.8 13.200l5.4-3.6" strokeWidth="1.4" />
    <ellipse cx="16" cy="18" rx="3.5" ry="2.6" transform="rotate(-20 16 18)" fill="currentColor" strokeWidth=".6" />
    <path d="M19.4 17V4.5" strokeWidth="1.6" />
  </Svg>
)
/** A spoken note: an x on a stem */
export const SpokenIcon = () => (
  <Svg>
    <path d="M7 14.500l7 6.500M14 14.500l-7 6.500" strokeWidth="1.9" />
    <path d="M14 14.500V3.6" strokeWidth="1.6" />
  </Svg>
)
/** Two voices on a staff, one with stems up and one with stems down */
export const VoicesIcon = () => (
  <Svg>
    <ellipse cx="8" cy="11" rx="3.2" ry="2.3" transform="rotate(-20 8 11)" fill="currentColor" strokeWidth=".6" />
    <path d="M11 10.2V2.5" strokeWidth="1.6" />
    <ellipse cx="16" cy="13.5" rx="3.2" ry="2.3" transform="rotate(-20 16 13.5)" fill="currentColor" strokeWidth=".6" />
    <path d="M13 14.3v7.2" strokeWidth="1.6" />
  </Svg>
)
export const DotIcon = ({ n }: { n: number }) => (
  <Svg>
    <ellipse cx="8" cy="14" rx="3.7" ry="2.7" transform="rotate(-20 8 14)" fill="currentColor" strokeWidth=".6" />
    <circle cx="15" cy="14" r="1.5" fill="currentColor" stroke="none" />
    {n > 1 && <circle cx="19.5" cy="14" r="1.5" fill="currentColor" stroke="none" />}
  </Svg>
)
export const RestIcon = () => (
  <Svg>
    <path d="M9.5 3.5l4.6 5.4c-2.6 2-2.8 3.4.4 6.6-3.2-1-5 .5-2.6 4.4" strokeWidth="2.2" strokeLinejoin="round" />
  </Svg>
)
const two = (
  <>
    <ellipse cx="6" cy="9" rx="3" ry="2.2" fill="currentColor" strokeWidth=".5" transform="rotate(-20 6 9)" />
    <ellipse cx="18" cy="9" rx="3" ry="2.2" fill="currentColor" strokeWidth=".5" transform="rotate(-20 18 9)" />
  </>
)
export const TieIcon = () => <Svg>{two}<path d="M6.5 14c3 4 8 4 11 0" strokeWidth="1.8" /></Svg>
export const SlurIcon = () => (
  <Svg>
    <ellipse cx="6" cy="17" rx="3" ry="2.2" fill="currentColor" strokeWidth=".5" transform="rotate(-20 6 17)" />
    <ellipse cx="18" cy="13" rx="3" ry="2.2" fill="currentColor" strokeWidth=".5" transform="rotate(-20 18 13)" />
    <path d="M5 11.5C8 4.5 14 4 18 7.8" strokeWidth="1.8" />
  </Svg>
)
export const TripletIcon = () => (
  <Svg>
    <path d="M3 9V6h5M21 9V6h-5" strokeWidth="1.5" />
    <text x="12" y="10" textAnchor="middle" fontSize="10" fontWeight="700" fill="currentColor" stroke="none">3</text>
    <path d="M5 19v-6h14v6M12 13v6" strokeWidth="1.7" />
  </Svg>
)
export const HairpinIcon = ({ dim }: { dim?: boolean }) => <Svg><path d={dim ? 'M4 6l16 6L4 18' : 'M20 6L4 12l16 6'} strokeWidth="1.7" /></Svg>
export const AccidentalIcon = ({ alter }: { alter: number }) => (
  <Svg>
    {alter === 1 && <path d="M9.5 5v15M14.5 4v15M6.5 10.5l11-3M6.5 16.5l11-3" strokeWidth="1.8" />}
    {alter === 0 && <path d="M9 3.5v13.2l6-1.7M15 20.5V7.3L9 9" strokeWidth="1.8" strokeLinejoin="round" />}
    {alter === -1 && <path d="M9 3.5v16c4-2.4 6.5-4.600 6.500-7 0-2.700-4-2.700-6.500 0" strokeWidth="1.8" strokeLinejoin="round" />}
  </Svg>
)
/** Two notes with a beam, or with a flag each */
export const BeamIcon = ({ split }: { split?: boolean }) => (
  <Svg>
    <ellipse cx="5.5" cy="18" rx="2.9" ry="2.1" transform="rotate(-20 5.5 18)" fill="currentColor" strokeWidth=".6" />
    <ellipse cx="15.5" cy="18" rx="2.9" ry="2.1" transform="rotate(-20 15.5 18)" fill="currentColor" strokeWidth=".6" />
    <path d="M8.3 17V5M18.3 17V5" strokeWidth="1.5" />
    {split ? <path d="M8.3 5.5c.3 2 3 2.2 2.7 5M18.3 5.5c.3 2 3 2.2 2.7 5" strokeWidth="1.6" /> : <path d="M8.3 6h10" strokeWidth="3.4" strokeLinecap="butt" />}
  </Svg>
)
/** A new bar before or after the one that is there */
export const AddBarIcon = ({ after }: { after?: boolean }) => (
  <Svg>
    <g transform={after ? undefined : 'matrix(-1 0 0 1 24 0)'}>
      <path d="M2.5 6v12M11.5 6v12M2.5 6h9M2.5 12h9M2.5 18h9" strokeWidth="1.5" />
      <path d="M18.5 8.5v7M15 12h7" strokeWidth="2" />
    </g>
  </Svg>
)
export type Line = 'single' | 'double' | 'final' | 'start' | 'end'
/** Barlines as they are printed */
export const BarlineIcon = ({ line }: { line: Line }) => (
  <Svg>
    <g transform={line === 'start' ? 'matrix(-1 0 0 1 24 0)' : undefined}>
      {line === 'single' && <path d="M12 4v16" strokeWidth="1.5" />}
      {line === 'double' && <path d="M9.8 4v16M14.2 4v16" strokeWidth="1.5" />}
      {line !== 'single' && line !== 'double' && <path d="M11 4v16" strokeWidth="1.5" />}
      {line !== 'single' && line !== 'double' && <path d="M16 4v16" strokeWidth="4" strokeLinecap="butt" />}
      {(line === 'start' || line === 'end') && <path d="M6.5 9.2v.01M6.5 14.8v.01" strokeWidth="2.8" />}
    </g>
  </Svg>
)

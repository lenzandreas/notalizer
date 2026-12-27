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
export const GraceIcon = () => (
  <Svg>
    <ellipse cx="6" cy="17.5" rx="2.5" ry="1.8" transform="rotate(-20 6 17.5)" fill="currentColor" strokeWidth=".6" />
    <path d="M8.4 16.800V8c.300 1.7 2.6 1.9 2.3 4.300M5.8 13.200l5.4-3.6" strokeWidth="1.4" />
    <ellipse cx="16" cy="18" rx="3.5" ry="2.6" transform="rotate(-20 16 18)" fill="currentColor" strokeWidth=".6" />
    <path d="M19.4 17V4.5" strokeWidth="1.6" />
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

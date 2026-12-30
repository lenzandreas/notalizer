/** The field over the text after the music, to change it where it stands. */
import { useEffect, useRef, useState } from 'react'
import * as S from '../store'
import { AFTER, type Geometry } from './geometry'

export function AfterField({ geo }: { geo: Geometry }) {
  const [text, setText] = useState(() => S.get().score.after ?? '')
  // it stays where it was opened, and the last text is kept however it is closed
  const [box] = useState(() => geo.items.get(AFTER))
  const last = useRef(text)
  useEffect(() => () => void (last.current !== (S.get().score.after ?? '') && S.setAfter(last.current)), [])
  if (!box) return null
  const rows = text.split('\n').length
  return (
    <div className="entry" style={{ left: box.x - 12, top: box.y - 12 }}>
      <textarea
        aria-label="Text after the music"
        autoFocus
        spellCheck={false}
        value={text}
        style={{ width: Math.max(box.w + 48, 320), height: `max(${Math.round(box.h + 40)}px, ${(rows + 1) * 1.35}em)` }}
        onChange={(e) => {
          last.current = e.target.value
          setText(e.target.value)
        }}
        onBlur={() => S.get().entry?.kind === 'after' && S.set({ entry: undefined })}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') S.set({ entry: undefined })
        }}
      />
    </div>
  )
}

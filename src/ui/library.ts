/** Scores kept in the browser (IndexedDB), and the scans, PDFs and recordings they were read from. */
import type { Mark } from '../audio/mark'
import type { Score } from '../model/types'
import type { Place } from '../omr/page'
import type { Drawing } from '../render/sheet'

export interface Entry {
  id: string
  title: string
  updated: number
  score: Score
}
/** The file a score was read from */
export interface Original {
  /** The same as that of the score */
  id: string
  name: string
  type: string
  /** Empty until a recording has been made smaller */
  data: ArrayBuffer
  storing?: boolean
  /** Scan or PDF: where the bars stand, by their ids */
  places?: Record<string, Place>
  /** Recording: to find its exact beginning again. The bars of the score know when they are heard. */
  mark?: Mark
}
/** How the last score looked, to show it before the engraving engine has started */
export interface Picture {
  id: 'last'
  score: string
  /** The time of saving of the score that it shows */
  updated: number
  /** Width of the lines and the like */
  look: string
  drawing: Drawing
}
type Store = 'scores' | 'originals' | 'pictures'
/** Open databases. They stay open because a page that is being left has no time to open one before it saves. */
const opened: Partial<Record<Store, IDBDatabase>> = {}
// a database for each, so that older versions of the app can still open the scores
const open = (store: Store) =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(store === 'scores' ? 'notalizer' : `notalizer-${store}`, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(store, { keyPath: 'id' })
    r.onsuccess = () => {
      const db = r.result
      const drop = () => {
        db.close()
        if (opened[store] === db) delete opened[store]
      }
      // another window wants to change or delete it, or the browser has closed it
      db.onversionchange = db.onclose = drop
      // two may have been opened at the same time
      if (opened[store]) db.close()
      ok((opened[store] ??= db))
    }
    r.onerror = () => no(r.error)
  })
/** With an open database the work is handed to the browser at once, before this returns. */
async function run<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = opened[store] ?? (await open(store))
  return new Promise<T>((ok, no) => {
    const tx = db.transaction(store, mode)
    const r = fn(tx.objectStore(store))
    tx.oncomplete = () => ok(r.result)
    tx.onerror = tx.onabort = () => no(tx.error)
    if (mode === 'readwrite') tx.commit()
  })
}
export const saveEntry = (e: Entry) => run('scores', 'readwrite', (s) => s.put(e))
export const loadEntry = (id: string) => run('scores', 'readonly', (s) => s.get(id) as IDBRequest<Entry | undefined>)
export const deleteEntry = (id: string) => run('scores', 'readwrite', (s) => s.delete(id))
export const listEntries = async () => ((await run('scores', 'readonly', (s) => s.getAll())) as Entry[]).sort((a, b) => b.updated - a.updated)

export const saveOriginal = (o: Original) => run('originals', 'readwrite', (s) => s.put(o))
export const loadOriginal = (id: string) => run('originals', 'readonly', (s) => s.get(id) as IDBRequest<Original | undefined>)
export const deleteOriginal = (id: string) => run('originals', 'readwrite', (s) => s.delete(id))

export const savePicture = (p: Picture) => run('pictures', 'readwrite', (s) => s.put(p))
export const loadPicture = () => run('pictures', 'readonly', (s) => s.get('last') as IDBRequest<Picture | undefined>)

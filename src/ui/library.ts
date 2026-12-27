/** Scores kept in the browser (IndexedDB), and the scans, PDFs and recordings they were read from. */
import type { Mark } from '../audio/mark'
import type { Score } from '../model/types'
import type { Place } from '../omr/page'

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
type Store = 'scores' | 'originals'
// two databases, so that older versions of the app can still open the scores
const open = (store: Store) =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(store === 'scores' ? 'notalizer' : 'notalizer-originals', 1)
    r.onupgradeneeded = () => r.result.createObjectStore(store, { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
async function run<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open(store)
  return new Promise<T>((ok, no) => {
    const tx = db.transaction(store, mode)
    const r = fn(tx.objectStore(store))
    tx.oncomplete = () => {
      db.close()
      ok(r.result)
    }
    tx.onerror = tx.onabort = () => {
      db.close()
      no(tx.error)
    }
  })
}
export const saveEntry = (e: Entry) => run('scores', 'readwrite', (s) => s.put(e))
export const loadEntry = (id: string) => run('scores', 'readonly', (s) => s.get(id) as IDBRequest<Entry | undefined>)
export const deleteEntry = (id: string) => run('scores', 'readwrite', (s) => s.delete(id))
export const listEntries = async () => ((await run('scores', 'readonly', (s) => s.getAll())) as Entry[]).sort((a, b) => b.updated - a.updated)

export const saveOriginal = (o: Original) => run('originals', 'readwrite', (s) => s.put(o))
export const loadOriginal = (id: string) => run('originals', 'readonly', (s) => s.get(id) as IDBRequest<Original | undefined>)
export const deleteOriginal = (id: string) => run('originals', 'readwrite', (s) => s.delete(id))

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
// a database for each, so that older versions of the app can still open the scores
const open = (store: Store) =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(store === 'scores' ? 'notalizer' : `notalizer-${store}`, 1)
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

const LEFT = 'nz-left-'
/** Keeps a score of a page that is being left. The database would not finish in time, this store does. */
export function leaveBehind(e: Entry) {
  try {
    localStorage.setItem(LEFT + e.id, JSON.stringify(e))
  } catch {
    /* private mode, or too large */
  }
}
export function forgetLeft(id: string) {
  try {
    localStorage.removeItem(LEFT + id)
  } catch {
    /* private mode */
  }
}
/** Takes the scores that were left behind into the database, unless it has newer ones. */
export async function recoverLeft() {
  try {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith(LEFT))) {
      const e = JSON.parse(localStorage.getItem(key)!) as Entry
      const now = await loadEntry(e.id)
      if (!now || now.updated < e.updated) await saveEntry(e)
      localStorage.removeItem(key)
    }
  } catch (e) {
    console.error(e)
  }
}

export const saveOriginal = (o: Original) => run('originals', 'readwrite', (s) => s.put(o))
export const loadOriginal = (id: string) => run('originals', 'readonly', (s) => s.get(id) as IDBRequest<Original | undefined>)
export const deleteOriginal = (id: string) => run('originals', 'readwrite', (s) => s.delete(id))

export const savePicture = (p: Picture) => run('pictures', 'readwrite', (s) => s.put(p))
export const loadPicture = () => run('pictures', 'readonly', (s) => s.get('last') as IDBRequest<Picture | undefined>)

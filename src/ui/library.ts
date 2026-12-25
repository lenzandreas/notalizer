/** Scores kept in the browser (IndexedDB). */
import type { Score } from '../model/types'

export interface Entry {
  id: string
  title: string
  updated: number
  score: Score
}
const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('notalizer', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('scores', { keyPath: 'id' })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  return new Promise<T>((ok, no) => {
    const tx = db.transaction('scores', mode)
    const r = fn(tx.objectStore('scores'))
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
export const saveEntry = (e: Entry) => run('readwrite', (s) => s.put(e))
export const loadEntry = (id: string) => run('readonly', (s) => s.get(id) as IDBRequest<Entry | undefined>)
export const deleteEntry = (id: string) => run('readwrite', (s) => s.delete(id))
export const listEntries = async () => ((await run('readonly', (s) => s.getAll())) as Entry[]).sort((a, b) => b.updated - a.updated)

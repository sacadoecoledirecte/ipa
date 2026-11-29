// Petit accès clé → valeur à IndexedDB (le stockage durable des navigateurs et de l'appli mobile).

const DB_NAME = 'sacado'
const STORES = ['files', 'keys'] as const
type StoreName = (typeof STORES)[number]

let dbPromise: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('IndexedDB indisponible'))
    })
    dbPromise.catch(() => {
      dbPromise = null
    })
  }
  return dbPromise
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode)
        const req = fn(tx.objectStore(store))
        tx.oncomplete = () => resolve(req.result as T)
        tx.onerror = () => reject(tx.error ?? req.error)
        tx.onabort = () => reject(tx.error ?? new Error('Transaction annulée'))
      })
  )
}

export const idb = {
  get<T>(store: StoreName, key: string): Promise<T | undefined> {
    return run<T | undefined>(store, 'readonly', (s) => s.get(key))
  },
  set(store: StoreName, key: string, value: unknown): Promise<void> {
    return run<unknown>(store, 'readwrite', (s) => s.put(value, key)).then(() => undefined)
  },
  delete(store: StoreName, key: string): Promise<void> {
    return run<unknown>(store, 'readwrite', (s) => s.delete(key)).then(() => undefined)
  }
}

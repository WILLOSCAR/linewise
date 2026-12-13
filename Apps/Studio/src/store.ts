import type { Wall } from './model.ts'

let connection: Promise<IDBDatabase> | undefined
function db() {
  if (!connection)
    connection = new Promise((resolve, reject) => {
      const open = indexedDB.open('linewise-studio', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('walls', { keyPath: 'id' })
      open.onerror = () => reject(open.error)
      open.onsuccess = () => resolve(open.result)
    })
  return connection
}
// Resolve only after the transaction commits, including quota failures.
async function transact<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const store = await db()
  return new Promise<T>((resolve, reject) => {
    const tx = store.transaction('walls', mode),
      request = fn(tx.objectStore('walls'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
export const loadWalls = async () =>
  ((await transact('readonly', (s) => s.getAll())) as Wall[]).sort((a, b) => b.updated - a.updated)
export const saveWall = (w: Wall) => transact('readwrite', (s) => s.put(w))
export const deleteWall = (id: string) => transact('readwrite', (s) => s.delete(id))

export function download(wall: Wall) {
  const blob = new Blob([JSON.stringify({ schema: 'linewise.studio.1', wall })], {
    type: 'application/json',
  })
  saveFile(blob, 'Linewise-' + wall.id + '.json')
}
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

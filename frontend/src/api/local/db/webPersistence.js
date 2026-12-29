// Persists the sql.js database file in IndexedDB so the browser preview of the mobile build keeps its data
const IDB_NAME = 'aom-mobile-preview'
const STORE = 'files'
const KEY = 'sqlite'

function openIdb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function loadBytes() {
  const idb = await openIdb()
  return new Promise((resolve, reject) => {
    const request = idb.transaction(STORE).objectStore(STORE).get(KEY)
    request.onsuccess = () => resolve(request.result ?? null)
    request.onerror = () => reject(request.error)
  })
}

let timer = null

/** Debounced save; `exportBytes` is called when the save actually happens. */
export function saveSoon(exportBytes) {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    try {
      const idb = await openIdb()
      idb.transaction(STORE, 'readwrite').objectStore(STORE).put(exportBytes(), KEY)
    } catch (e) {
      console.error('Saving the preview database failed', e)
    }
  }, 300)
}

/**
 * The folder a ticket was last imported from, so the next import is one click. Only Chrome and Edge allow this;
 * the browser keeps it on this computer and asks the student before it is read again.
 */

const DATABASE = 'onward-folders';
const STORE = 'folders';

export const canRemember = () => typeof window.showDirectoryPicker === 'function' && 'indexedDB' in window;

function run(mode, work) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DATABASE, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction(STORE, mode);
      const asked = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        database.close();
        resolve(asked.result);
      };
      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    };
  });
}

// Remembering is a convenience: without it the student chooses the folder again.
export const rememberedFolder = (sessionId) => run('readonly', (store) => store.get(sessionId)).catch(() => null);
export const rememberFolder = (sessionId, handle) => run('readwrite', (store) => store.put(handle, sessionId)).catch(() => {});
export const forgetFolder = (sessionId) => run('readwrite', (store) => store.delete(sessionId)).catch(() => {});

/** Must be called from a click. */
export async function mayRead(handle) {
  return (await handle.queryPermission({ mode: 'read' })) === 'granted' || (await handle.requestPermission({ mode: 'read' })) === 'granted';
}

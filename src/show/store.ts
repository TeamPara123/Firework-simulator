import { parseShow, serializeShow, type Show } from './model';

/**
 * Everything kept on this device, in IndexedDB (separate from v1's data): shows and the songs they use.
 * Songs are stored once and shared by every show that uses them.
 */
const DB_NAME = 'vuurwerk-v2';
const SHOWS = 'shows';
const SONGS = 'songs';

export interface StoredSong { id: string; name: string; blob: Blob }

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(SHOWS)) d.createObjectStore(SHOWS, { keyPath: 'id' });
      if (!d.objectStoreNames.contains(SONGS)) d.createObjectStore(SONGS, { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { dbPromise = null; reject(r.error); };
  });
  return dbPromise;
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listShows(): Promise<Show[]> {
  const raw = await run<unknown[]>(SHOWS, 'readonly', s => s.getAll());
  const shows: Show[] = [];
  for (const r of raw) { try { shows.push(parseShow(r)); } catch { /* skip a damaged entry */ } }
  return shows.sort((a, b) => b.updatedAt - a.updatedAt);
}
export const saveShow = (s: Show): Promise<IDBValidKey> =>
  run(SHOWS, 'readwrite', st => st.put(structuredClone({ ...s, updatedAt: Date.now() })));
export const deleteShow = (id: string): Promise<undefined> => run(SHOWS, 'readwrite', s => s.delete(id));

export const listSongs = (): Promise<StoredSong[]> => run<StoredSong[]>(SONGS, 'readonly', s => s.getAll());
export const getSong = (id: string): Promise<StoredSong | undefined> => run<StoredSong | undefined>(SONGS, 'readonly', s => s.get(id));
export const saveSong = (song: StoredSong): Promise<IDBValidKey> => run(SONGS, 'readwrite', s => s.put(song));
export const deleteSong = (id: string): Promise<undefined> => run(SONGS, 'readwrite', s => s.delete(id));

/** Downloads a show as a .json file (without the song: only its name travels along). */
export function exportShow(s: Show): void {
  const url = URL.createObjectURL(new Blob([serializeShow(s)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${s.name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'show'}.vuurwerk.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads a show file; it gets a new id so importing twice never overwrites anything. */
export async function importShow(file: File, newId: () => string): Promise<Show> {
  const show = parseShow(JSON.parse(await file.text()));
  return { ...show, id: newId() };
}

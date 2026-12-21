import { decodeSong, type Song } from './music';
import { deleteSong, getSong, listSongs, saveSong, type StoredSong } from '../show/store';
import { newId } from '../show/model';

/** The songs on this device; decoded songs are kept in memory once used. */
export class SongLibrary {
  private readonly decoded = new Map<string, Promise<Song>>();

  constructor(private readonly ctx: () => BaseAudioContext) {}

  list(): Promise<StoredSong[]> { return listSongs(); }

  /** Stores audio files; returns the stored songs (files the browser can't keep are skipped). */
  async add(files: File[]): Promise<StoredSong[]> {
    const added: StoredSong[] = [], known = await listSongs().catch(() => [] as StoredSong[]);
    for (const f of files) {
      const name = f.name.replace(/\.[^.]+$/, '');
      // The same file again (same name and size) is the song already here, not a second copy.
      const same = known.find(k => k.name === name && k.blob.size === f.size);
      if (same) { added.push(same); continue; }
      const s = { id: newId(), name, blob: f };
      try { await saveSong(s); added.push(s); known.push(s); } catch { /* storage full or unavailable */ }
    }
    return added;
  }

  /** Keeps the songs that can be played and removes the rest again; returns both. */
  async check(songs: StoredSong[]): Promise<{ ok: StoredSong[]; failed: StoredSong[] }> {
    const ok: StoredSong[] = [], failed: StoredSong[] = [];
    for (const s of songs) {
      try { if (await this.load(s.id)) ok.push(s); else failed.push(s); }
      catch { failed.push(s); await this.remove(s.id).catch(() => {}); }
    }
    return { ok, failed };
  }

  /** The decoded song, or null when it is no longer on this device. Throws when the audio can't be decoded. */
  async load(id: string): Promise<Song | null> {
    let p = this.decoded.get(id);
    if (!p) {
      const stored = await getSong(id);
      if (!stored) return null;
      p = decodeSong(this.ctx(), stored.id, stored.name, stored.blob);
      this.decoded.set(id, p);
      p.catch(() => this.decoded.delete(id));
    }
    return p;
  }

  async remove(id: string): Promise<void> { this.decoded.delete(id); await deleteSong(id); }
}

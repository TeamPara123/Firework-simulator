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
    const added: StoredSong[] = [];
    for (const f of files) {
      const s = { id: newId(), name: f.name.replace(/\.[^.]+$/, ''), blob: f };
      try { await saveSong(s); added.push(s); } catch { /* storage full or unavailable */ }
    }
    return added;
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

/**
 * Undo/redo as a stack of snapshots. Shows are small (a few hundred cues at most), so copying the whole
 * state before each change is simpler and safer than inverse commands.
 */
export class History<T> {
  private readonly undoStack: T[] = [];
  private readonly redoStack: T[] = [];

  constructor(private readonly limit = 200) {}

  /** Call before a change, with the state as it was. */
  record(before: T): void {
    this.undoStack.push(structuredClone(before));
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  /** Returns the state to go back to, or null; `current` becomes redoable. */
  undo(current: T): T | null {
    const prev = this.undoStack.pop();
    if (prev === undefined) return null;
    this.redoStack.push(structuredClone(current));
    return prev;
  }

  redo(current: T): T | null {
    const next = this.redoStack.pop();
    if (next === undefined) return null;
    this.undoStack.push(structuredClone(current));
    return next;
  }

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  clear(): void { this.undoStack.length = 0; this.redoStack.length = 0; }
}

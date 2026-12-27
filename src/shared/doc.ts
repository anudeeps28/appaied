import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Cipher { encrypt(text: string): Buffer; decrypt(data: Buffer): string }

export interface Doc<T> {
  get(): T;
  update(change: (value: T) => T): T;
  onChange(listener: () => void): void;
}

export interface DocOptions<T> {
  /** Told once when the file could not be read. `restored` is true when an earlier copy could be used instead. */
  onUnreadable(error: unknown, restored: boolean): void;
  /** Brings what an older version of the app saved up to today's shape. Runs every time the file is opened. */
  upgrade?(saved: T): T;
}

const COPY_EVERY_MS = 86_400_000;
const pause = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** On Windows a virus scanner can hold a file for a moment, so try a few times. */
function replaceFile(from: string, to: string): void {
  for (let i = 0; ; i += 1) {
    try { renameSync(from, to); return; } catch (error) {
      if (i >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      pause(40);
    }
  }
}

/** Waits until the disk really has it, so a power cut can't leave an empty file under the right name. */
function writeSurely(file: string, data: Buffer): void {
  const handle = openSync(`${file}.tmp`, 'w', 0o600);
  try { writeFileSync(handle, data); fsyncSync(handle); } finally { closeSync(handle); }
  replaceFile(`${file}.tmp`, file);
}

/** One encrypted JSON file, replaced whole on every change so a crash never leaves half a file. */
export function openDoc<T extends object>(file: string, cipher: Cipher, initial: T, options: DocOptions<T>): Doc<T> {
  const copy = `${file}.earlier`;
  const read = (path: string): T => {
    const saved = { ...initial, ...(JSON.parse(cipher.decrypt(readFileSync(path))) as Partial<T>) };
    return options.upgrade ? options.upgrade(saved) : saved;
  };
  let copiedAt = 0;
  /** An earlier copy to go back to. Not having one is no reason to stop. */
  const keepCopy = (): void => {
    copiedAt = Date.now();
    try { if (existsSync(file)) copyFileSync(file, copy); } catch { /* The disk may be full. The file itself is fine. */ }
  };
  const load = (): T => {
    if (!existsSync(file)) return initial;
    try {
      const value = read(file);
      keepCopy();
      return value;
    } catch (error) {
      // Keep the file: it may be readable again once the system's secure storage is available.
      renameSync(file, `${file}.unreadable-${Date.now()}`);
      let earlier: T | null = null;
      try { earlier = read(copy); } catch { /* No copy, or that one can't be read either. */ }
      options.onUnreadable(error, earlier !== null);
      return earlier ?? initial;
    }
  };
  mkdirSync(dirname(file), { recursive: true });
  let value = load();
  let listeners: (() => void)[] = [];
  return {
    get: () => value,
    update(change) {
      const next = change(value);
      if (next === value) return value;
      if (Date.now() - copiedAt > COPY_EVERY_MS) keepCopy();
      writeSurely(file, cipher.encrypt(JSON.stringify(next)));
      value = next;
      listeners.forEach(listener => listener());
      return value;
    },
    onChange(listener) { listeners = [...listeners, listener]; },
  };
}

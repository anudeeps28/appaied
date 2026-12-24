import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Cipher { encrypt(text: string): Buffer; decrypt(data: Buffer): string }

export interface Doc<T> {
  get(): T;
  update(change: (value: T) => T): T;
  onChange(listener: () => void): void;
}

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

/** One encrypted JSON file, replaced whole on every change so a crash never leaves half a file. */
export function openDoc<T extends object>(file: string, cipher: Cipher, initial: T, onUnreadable: (error: unknown) => void): Doc<T> {
  const load = (): T => {
    if (!existsSync(file)) return initial;
    try {
      return { ...initial, ...(JSON.parse(cipher.decrypt(readFileSync(file))) as Partial<T>) };
    } catch (error) {
      // Keep the file: it may be readable again once the system's secure storage is available.
      renameSync(file, `${file}.unreadable-${Date.now()}`);
      onUnreadable(error);
      return initial;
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
      writeFileSync(`${file}.tmp`, cipher.encrypt(JSON.stringify(next)), { mode: 0o600 });
      replaceFile(`${file}.tmp`, file);
      value = next;
      listeners.forEach(listener => listener());
      return value;
    },
    onChange(listener) { listeners = [...listeners, listener]; },
  };
}

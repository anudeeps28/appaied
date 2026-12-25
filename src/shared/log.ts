import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { safeError } from './errors.ts';

const MAX_BYTES = 1_000_000;

export interface LogEntry { step: string; site?: string; fields?: string[]; note?: string; error?: unknown }
export interface Log { write(entry: LogEntry): void; read(): string }

const hostOf = (site: string): string => {
  try { return new URL(site).host; } catch { return site; }
};

/** Local log. Callers pass field labels, never answers; errors are stripped of quoted text. */
export function createLog(file: string, onWrite: (entry: LogEntry) => void = () => undefined): Log {
  mkdirSync(dirname(file), { recursive: true });
  return {
    write(entry) {
      const { step, site, fields, note, error } = entry;
      const line = {
        at: new Date().toISOString(),
        step,
        ...(site ? { site: hostOf(site) } : {}),
        ...(fields ? { fields: fields.map(f => f.slice(0, 120)) } : {}),
        ...(note ? { note } : {}),
        ...(error === undefined ? {} : { error: safeError(error) }),
      };
      try {
        if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, `${file}.old`);
        appendFileSync(file, `${JSON.stringify(line)}\n`);
      } catch (cause) {
        console.error('Could not write the log', cause);
      }
      onWrite(entry);
    },
    read: () => (existsSync(file) ? readFileSync(file, 'utf8') : ''),
  };
}

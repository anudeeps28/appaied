import { randomUUID } from 'node:crypto';
import { safeError, type LogEntry } from './shared/index.ts';

/** Where error reports go. Empty means this build has nowhere to send them, so it never asks and never sends. */
export const REPORT_DSN = '';

/** Steps worth hearing about although nothing crashed: the person could not get on. */
const STUCK = /^(ai_check|ai_install|ai_sign_in|sign_in_\w+)$/;
const FINE = /^(exit 0|in)$/;

/** Links, folders and long numbers can say who someone is or where they applied. */
export const scrub = (text: string): string => text
  .replace(/\b[a-z][\w+.-]*:\/\/\S+/gi, '<link>')
  .replace(/(?:[A-Za-z]:)?[\\/][^\s:,)]*(?:[\\/][^:,)\n]*)?/g, '<path>')
  .replace(/\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|co|jobs|ai|dev)\b/gi, '<site>')
  .replace(/\d{5,}/g, '<number>')
  .slice(0, 300);

/** What one log line becomes when it is sent, or null when it is nobody else's business. */
export function toReport({ step, error, note }: LogEntry): { step: string; text: string } | null {
  if (error !== undefined) return { step, text: scrub(safeError(error)) };
  if (STUCK.test(step) && note && !FINE.test(note)) return { step, text: scrub(note) };
  return null;
}

export interface Reports { possible: boolean; note(entry: LogEntry): void }

/** Sends the failed step, the error, the app version and the system. Each different problem goes once per run. */
export function createReports(options: { version: string; system: string; allowed: () => boolean; dsn?: string; send?: typeof fetch }): Reports {
  const { version, system, allowed, dsn = REPORT_DSN, send = fetch } = options;
  const sent = new Set<string>();
  return {
    possible: dsn !== '',
    note(entry) {
      if (!dsn || !allowed()) return;
      const report = toReport(entry);
      if (!report || sent.has(`${report.step} ${report.text}`)) return;
      sent.add(`${report.step} ${report.text}`);
      const { protocol, host, pathname } = new URL(dsn);
      const event = {
        event_id: randomUUID().replaceAll('-', ''), timestamp: Date.now() / 1000, platform: 'other', level: 'error',
        release: `appaied@${version}`, message: { formatted: `${report.step}: ${report.text}` }, tags: { step: report.step, system }, fingerprint: [report.step, report.text],
      };
      const body = [{ event_id: event.event_id, dsn }, { type: 'event' }, event].map(part => JSON.stringify(part)).join('\n');
      send(`${protocol}//${host}/api${pathname}/envelope/`, { method: 'POST', headers: { 'content-type': 'application/x-sentry-envelope' }, body })
        .catch(() => { sent.delete(`${report.step} ${report.text}`); }); // Offline: it goes the next time it happens.
    },
  };
}

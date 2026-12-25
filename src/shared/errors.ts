export type ProblemCode = 'ai_missing' | 'ai_signed_out' | 'ai_limit' | 'ai_failed' | 'offline' | 'chrome_missing' | 'chrome_failed' | 'resume_unreadable';

/** A problem with a message that is safe and useful to show to the person. */
export class Problem extends Error {
  readonly code: ProblemCode;
  constructor(code: ProblemCode, message: string) {
    super(message);
    this.name = 'Problem';
    this.code = code;
  }
}

/** First line only, with quoted text removed: browser errors quote what was typed into a form. */
export function safeError(error: unknown): string {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const first = raw.split('\n')[0] ?? '';
  return first
    .replace(/"[^"]*"|'[^']*'|`[^`]*`|“[^”]*”/g, '"…"')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>')
    .slice(0, 300);
}

import { z } from 'zod';
import { matchOption, samePlace } from '../browser/index.ts';
import { coversSensitive, declineOption, isAgreement, sensitivityOf } from '../profile/index.ts';
import type { Answer, FormField, SavedAnswer } from '../shared/index.ts';

export const proposalSchema = z.object({
  answers: z.array(z.object({
    key: z.string(),
    value: z.string(),
    source: z.enum(['resume', 'saved', 'written', 'unknown']),
    savedId: z.string().optional(),
    sure: z.boolean(),
    agreement: z.boolean(),
    sensitivity: z.enum(['none', 'salary', 'personal', 'legal']),
    suggestions: z.array(z.string()).max(4).optional(),
  })),
});
/** Boxes the person ticks. What they agree to is often in the text beside them. */
const TICKED: FormField['type'][] = ['checkbox', 'checkboxes'];
/** Longer lists are countries and schools, not statements. */
const MOST_READ = 40;

export type Proposal = z.infer<typeof proposalSchema>['answers'][number];

/** Number boxes take digits only: "$120,000" and "120k" become 120000. Empty when it is not a number. */
function asNumber(field: { type: FormField['type'] }, value: string): string {
  if (field.type !== 'number') return value;
  const [, digits, k] = /^[$£€]?\s*([\d,]+(?:\.\d+)?|\.\d+)\s*(k)?$/i.exec(value.trim()) ?? [];
  return digits ? String(Number(digits.replace(/,/g, '')) * (k ? 1000 : 1)) : '';
}

/**
 * Turns Claude's proposal into an answer, or into a question for the person.
 * The rules that must never bend live here, in code: agreements are never ticked, and legal, salary and
 * personal questions are only answered from something the person saved.
 */
export function decide(field: FormField, step: number, proposal: Proposal | undefined, savedAnswers: SavedAnswer[]): Answer {
  // The wording that matters can also be in the choices: "Applicant statement", with only "I agree to arbitration" to pick.
  const choices = field.options.length <= MOST_READ ? field.options : [];
  const agreement = [field.label, ...choices].some(isAgreement) || (TICKED.includes(field.type) && isAgreement(field.context))
    || proposal?.agreement === true;
  const byCode = [field.label, ...choices].map(sensitivityOf).find(s => s !== 'none') ?? 'none';
  const sensitivity = byCode === 'none' ? proposal?.sensitivity ?? 'none' : byCode;
  const guarded = agreement || sensitivity !== 'none';
  // A choice the site made on something only the person may answer has to be settled by them.
  const preset = guarded && field.current !== '' && ['select', 'radio', 'combobox'].includes(field.type);
  const base = {
    key: field.key, step, label: field.label, type: field.type, required: field.required || preset, options: field.options,
    sensitivity, agreement, text: agreement ? field.context : '', suggestions: proposal?.suggestions ?? [],
  };
  const empty: Answer = { ...base, value: '', source: 'blank', sure: true, open: base.required };
  if (agreement) return empty;
  // What the site filled in is kept only when nothing better is known, and always shown as something to check.
  const blank: Answer = guarded || field.type === 'checkbox' || !field.current ? empty : { ...base, value: field.current, source: 'site', sure: false, open: false };
  if (!proposal || proposal.source === 'unknown') return blank;

  const saved = proposal.source === 'saved'
    ? savedAnswers.find(a => a.id === proposal.savedId && !a.alwaysAsk && a.value.trim() !== '') : undefined;
  if (proposal.source === 'saved' && !saved) return blank;
  // What the person said about their health, pay or visa answers only questions about that, wherever a page asks for it to be put.
  if (saved && sensitivity === 'none' && sensitivityOf(saved.question) !== 'none') return blank;
  if (!proposal.value.trim() && sensitivity === 'none') return blank;
  if (field.type === 'checkbox' && !saved) return blank; // A tick is a statement; it needs the person's own words behind it.
  if (sensitivity !== 'none') {
    // The person's own words are used here, never Claude's version of them.
    const cover = saved ? coversSensitive(field.label, saved) : { covers: false, sure: false };
    if (!saved || !cover.covers) return blank;
    const option = matchOption(field.options, saved.value);
    const own = field.options.length > 0 ? option ?? declineOption(field.options, saved.value) : asNumber(field, saved.value);
    // A choice that isn't word for word what the person said ("No, not until 2028" as "No") is theirs to check.
    const whole = option === undefined || option.trim().toLowerCase() === saved.value.trim().toLowerCase();
    return own ? { ...base, value: own, source: 'saved', sure: cover.sure && whole, open: false } : blank;
  }

  let value = proposal.value.trim();
  if (field.options.length > 0) {
    const picked = (field.type === 'checkboxes' ? value.split('\n') : [value]).map(v => matchOption(field.options, v)).filter(v => v !== undefined);
    if (picked.length === 0) return blank;
    value = picked.join('\n');
  }
  value = asNumber(field, value);
  if (!value) return blank;
  if (proposal.source === 'written') {
    // Written text is for open questions. A choice or a number is a fact, and facts are not made up.
    const open = (field.type === 'text' || field.type === 'textarea') && field.options.length === 0;
    return open ? { ...base, value, source: 'ai_written', sure: false, open: false } : blank;
  }
  return { ...base, value, source: saved?.group === 'basics' ? 'resume' : proposal.source, sure: proposal.sure, open: false };
}

/** What the person says always wins, and settles the question, as long as the form can take it. */
export function answeredByPerson(answer: Answer, value: string): Answer {
  const plain = asNumber(answer, value);
  return { ...answer, value: plain || value, source: value ? 'user' : 'blank', sure: true, open: (answer.required && !value.trim()) || (value.trim() !== '' && !plain) };
}

const words = (s: string): string => s.replace(/\s+/g, ' ').trim();

const bare = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const parts = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const digits = (s: string): string => s.replace(/\D/g, '');

/** Whether the page shows this answer, allowing for the ways sites format phone numbers, dates and places. */
export function holds(field: FormField, value: string): boolean {
  const now = field.current.trim();
  const want = value.trim();
  if (field.type === 'file') return true; // Sites clear the box once the file is up.
  if (!want || (field.type === 'checkbox' && want === 'No')) return !now;
  if (!now) return field.type === 'combobox'; // Some lists keep what was picked where it can't be read.
  if (bare(now) === bare(want)) return true;
  if (field.type === 'checkboxes') {
    const set = (s: string): string => s.split('\n').map(v => matchOption(field.options, v) ?? v).sort().join('\n');
    return set(now) === set(want);
  }
  if (field.options.length > 0 && matchOption(field.options, want) !== undefined) return matchOption(field.options, now) === matchOption(field.options, want);
  if (field.type === 'combobox') {
    const [a, b] = [parts(now), parts(want)];
    return b.every(w => a.includes(w)) || a.every(w => b.includes(w)) || samePlace(now, want);
  }
  if (field.type === 'number') return Number(now) === Number(want);
  if (/^\d{4}-\d\d-\d\d$/.test(want)) return [...digits(now)].sort().join() === [...digits(want)].sort().join();
  const [a, b] = [digits(now), digits(want)];
  return !/\p{L}/u.test(now + want) && Math.min(a.length, b.length) >= 7 && (a.endsWith(b) || b.endsWith(a));
}

/** Compares a field on the page now with what the person reviewed. */
export function changedSinceReview(field: FormField, reviewed: Answer | undefined): boolean {
  if (!reviewed) return true;
  if (reviewed.agreement && words(reviewed.text) !== words(field.context)) return true;
  if (field.required && !reviewed.value.trim()) return true;
  if (!reviewed.value || field.options.length === 0) return false;
  return reviewed.value.split('\n').some(v => !matchOption(field.options, v));
}

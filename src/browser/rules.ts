import type { FormField } from '../shared/index.ts';
import type { RawButton, RawField } from './scan.ts';

const SUBMIT = /\b(submit|send|finish)\b|^apply( now)?$|^complete application$/i;
/** Buttons near a form that send something else, or nothing. */
const NOT_THE_FORM = /\b(later|draft|alerts?|copy|code|resend|feedback)\b|^save\b(?!.*submit)/i;
const NEXT = /^(next|next step|continue|save (and|&) (continue|next)|continue to next step|review|review your application|review application)\b/i;
const APPLY = /^(apply|apply now|apply here|apply for (this|the) (job|position|role)|apply (on|at) .*|easy apply|apply manually|apply with(out)? .*|start (your )?application|i'?m interested)\b/i;
const CONFIRMED = /thank(s| you) for (applying|your (application|interest|submission))|application (has been |was |is )?(successfully )?(submitted|received|sent|complete)|we('ve| have) received your application|successfully (applied|submitted)|your application was sent/i;
const CONFIRMED_ALL = new RegExp(CONFIRMED.source, 'gi');
const CLOSED = /no longer (accepting|available|open|active)|(job|position|role|posting) (has been|is|was) (closed|filled|removed)|this job (has )?expired|page (you.re looking for )?(can.t be found|not found)|job not found/i;
const HUMAN = /verify (that )?you('re| are) (a )?human|are you a robot|unusual (traffic|activity)|checking your browser|security (check|verification)|press (and|&) hold/i;

const normal = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 160);

/** The button that sends the form. A bare "Apply" only counts when it belongs to a form; elsewhere it opens one. */
export function findSubmit(buttons: RawButton[]): RawButton | undefined {
  const could = buttons.filter(b => !b.link && SUBMIT.test(b.text) && !NOT_THE_FORM.test(b.text) && !NEXT.test(b.text) && (b.sends || !/^apply/i.test(b.text)));
  const own = could.filter(b => b.sends);
  const pool = own.length > 0 ? own : could;
  return pool.findLast(b => /\bsubmit\b/i.test(b.text)) ?? pool.findLast(b => !/^apply/i.test(b.text)) ?? pool.at(-1);
}
/** A button that could send the form is never treated as "next". */
export const findNext = (buttons: RawButton[]): RawButton | undefined => buttons.findLast(b => NEXT.test(b.text) && !SUBMIT.test(b.text));
/** A way in to the form. Never one that could itself send something. */
export function findApply(buttons: RawButton[]): RawButton | undefined {
  const could = buttons.filter(b => !b.sends && APPLY.test(b.text) && !/one.?click|1.?click|instant/i.test(b.text));
  return could.find(b => /manually|without/i.test(b.text)) ?? could[0];
}

/** The words on the page that say an application was received. */
export const confirmations = (text: string): string[] => [...text.matchAll(CONFIRMED_ALL)].map(m => m[0].toLowerCase());
export const looksClosed = (text: string): boolean => CLOSED.test(text);
export const asksForHuman = (text: string): boolean => text.length < 1500 && HUMAN.test(text);

/** Gives every field a name that stays the same the next time the form is opened. */
export function withKeys(fields: RawField[]): FormField[] {
  const counts = new Map<string, number>();
  return fields.map(field => {
    const base = `${field.type}:${normal(field.label)}`;
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    return { ...field, key: n === 1 ? base : `${base}#${n}` };
  });
}

/** Picks the option that means the same as `value`: exact first, then a clear single partial match. */
export function matchOption(options: string[], value: string): string | undefined {
  const want = normal(value);
  if (!want) return undefined;
  const exact = options.find(o => normal(o) === want);
  if (exact) return exact;
  // Whole words only: "Not sure" must never pick "No".
  const starts = (long: string, short: string): boolean => short !== '' && `${long} `.startsWith(`${short} `);
  const close = options.filter(o => starts(normal(o), want) || starts(want, normal(o)));
  return close.length === 1 ? close[0] : undefined;
}

const STATES: Record<string, string> = Object.fromEntries('Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY'
  .split(',').map(pair => [pair.slice(0, -3).toLowerCase(), pair.slice(-2).toLowerCase()]));
const COUNTRY: Record<string, string> = { usa: 'us', 'united states': 'us', 'united states of america': 'us', uk: 'gb', 'united kingdom': 'gb' };

/** Whether two ways of writing a town mean the same town: the same name, and the same state or country behind it. */
export function samePlace(option: string, value: string): boolean {
  const parts = (s: string): string[] => s.split(',').map(p => normal(p)).filter(Boolean);
  const [town, ...after] = parts(option);
  const [mine, ...rest] = parts(value);
  const short = (p: string): string => COUNTRY[p] ?? STATES[p] ?? p;
  const a = after.map(short);
  const b = rest.map(short);
  if (!town || town !== mine || a.length === 0 || b.length === 0) return false;
  // The first part after the town (the state, or a country with none) has to agree, and nothing may contradict it.
  return a[0] === b[0] && (a.length === 1 || b.length === 1 || a.at(-1) === b.at(-1));
}

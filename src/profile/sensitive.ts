import type { SavedAnswer, Sensitivity } from '../shared/index.ts';

const PERSONAL = /\b(disab\w*|veteran|military|race|racial|ethnic\w*|hispanic|latin[oax]\b|gender|sex(ual)?|orientation|transgender|lgbt\w*|pronouns?|religio\w*|marital|pregnan\w*|date of birth|birth ?date|age|social security|ssn|health condition)\b/i;
const SALARY = /\b(salary|compensation|pay|wage|hourly rate|desired rate|remuneration)\b/i;
const LEGAL = /\b(authori[sz]\w*|legally|eligib\w*|right to work|sponsor\w*|visa|work permit|citizen\w*|convict\w*|criminal|felony|misdemeanou?r|background check|drug|clearance|non-?compete|lawsuit|over 18|18 years|government official|export control)\b/i;
const AGREEMENT = /\b(i|we|you) (hereby )?(agree|accept|consent|acknowledge|certify|attest|declare|authori[sz]e|understand|confirm|have read)\b|\b(agreement|arbitrat\w*|terms (of|and)|privacy (policy|notice|statement)|gdpr|data processing|ai policy|acknowledge?ment|certification statement|signature|e-?signature|sign here|by (checking|ticking|clicking|submitting|signing|selecting))\b/i;

/** Decided in code, so a mistake by the AI cannot turn one of these into a guess. */
export function sensitivityOf(question: string): Sensitivity {
  if (PERSONAL.test(question)) return 'personal';
  if (SALARY.test(question)) return 'salary';
  if (LEGAL.test(question)) return 'legal';
  return 'none';
}

export const isAgreement = (label: string): boolean => AGREEMENT.test(label);

/** What a sensitive question is really about. A saved answer only counts for a question on the same thing. */
const TOPICS: [string, RegExp][] = [
  ['needs sponsorship', /\b(requir|need)[^.?]*sponsor|sponsor[^.?]*\b(requir|need)/i], ['sponsorship', /^(?!.*\b(requir|need)).*sponsor/is],
  ['has a visa', /^(?!.*sponsor).*(visa|work permit)/is], ['citizenship', /citizen/i], ['right to work', /^(?!.*sponsor).*(authori[sz]|legally|right to work|eligib)/is],
  ['criminal record', /convict|criminal|felony|misdemean/i], ['background check', /background check/i], ['drugs', /drug/i], ['clearance', /clearance/i],
  ['non-compete', /non-?compete/i], ['over 18', /\b18\b/], ['disability', /disab|health condition/i], ['veteran', /veteran|military/i], ['hispanic', /hispanic|latin/i],
  ['race', /\brac(e|ial)\b|ethnic/i], ['orientation', /orientation|lgbt/i], ['transgender', /transgender/i], ['pronouns', /pronoun/i], ['gender', /gender|\bsex\b/i],
  ['religion', /religio/i], ['marital', /marital/i], ['pregnancy', /pregnan/i], ['birth date', /birth|\bage\b/i], ['social security', /social security|ssn/i],
];
const TWIST = /\b(without|unable|cannot|can't|not|never|restrict\w*|limit\w*|except)\b/i;
const PLACES: [string, RegExp][] = [
  ['us', /\b(US|U\.S|USA|[Uu]nited [Ss]tates|America)\b|\bthe us\b/], ['canada', /\bcanad/i], ['uk', /\b(UK|united kingdom|britain|england|scotland)\b/i], ['eu', /\b(EU|EEA|europe\w*)\b/i],
  ['india', /\bindia\b/i], ['ireland', /\bireland\b/i], ['germany', /\bgermany\b/i], ['france', /\bfrance\b/i], ['spain', /\bspain\b/i], ['netherlands', /\bnetherlands\b/i], ['poland', /\bpoland\b/i],
  ['australia', /\baustralia\b/i], ['new zealand', /\bnew zealand\b/i], ['mexico', /\bmexico\b/i], ['brazil', /\bbrazil\b/i], ['japan', /\bjapan\b/i], ['singapore', /\bsingapore\b/i], ['israel', /\bisrael\b/i],
];
const DECLINE = /declin|prefer not|(do not|don['’]?t) (wish|want)|not (to )?(say|answer|disclose|specif)/i;

const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const topicsOf = (q: string): string[] => [
  ...TOPICS.filter(([, r]) => r.test(q)).map(([name]) => name),
  ...(SALARY.test(q) ? [`${/\b(current|present|previous|last)\b/i.test(q) && !/expect|desir|target|want|require/i.test(q) ? 'pay now' : 'pay wanted'}${/hour/i.test(q) ? ' by the hour' : ''}`] : []),
];
/** Somewhere named that is not on the list of places, such as "in Sweden". */
const elsewhere = (q: string): boolean =>
  /\b(in|within|into)\s+(the\s+)?\p{Lu}[\p{L}]+/u.test(PLACES.reduce((text, [, r]) => text.replace(new RegExp(r.source, `${r.flags}g`), ' '), q));
const placesOf = (q: string): string[] => PLACES.filter(([, r]) => r.test(q)).map(([name]) => name);

/** Whether a saved answer may be used for this sensitive question, and whether the person should look twice. */
export function coversSensitive(question: string, saved: SavedAnswer): { covers: boolean; sure: boolean } {
  const no = { covers: false, sure: false };
  if (saved.group === 'basics' || saved.alwaysAsk || !saved.value.trim()) return no;
  if (plain(saved.question) === plain(question)) return { covers: true, sure: true };
  const [asked, had] = [topicsOf(question), topicsOf(saved.question)];
  if (!asked[0] || asked.join() !== had.join() || TWIST.test(question) !== TWIST.test(saved.question)) return no;
  const [there, here] = [placesOf(question), placesOf(saved.question)];
  if (elsewhere(question) || elsewhere(saved.question) || (there.length > 0 && there.join() !== here.join())) return no;
  const twoInOne = asked[0].includes('sponsor') && /authori[sz]|right to work/i.test(question);
  return { covers: true, sure: there.join() === here.join() && !twoInOne };
}

/** Finds the option that says "I'd rather not say", when that is what the person saved. */
export function declineOption(options: string[], value: string): string | undefined {
  const found = DECLINE.test(value) ? options.filter(o => DECLINE.test(o)) : [];
  return found.length === 1 ? found[0] : undefined;
}

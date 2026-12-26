import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { changedSinceReview, decide, type Proposal } from '../src/applications/policy.ts';
import { findNext, findSubmit, matchOption, samePlace } from '../src/browser/rules.ts';
import { titleFits, topYearlyPay, withinLimits, type Listing, type Want } from '../src/jobs/match.ts';
import { coversSensitive, isAgreement, sensitivityOf } from '../src/profile/index.ts';
import { openDoc, safeError, type FormField } from '../src/shared/index.ts';
import { proposeAnswers } from '../src/applications/writer.ts';
import { fakeAi, job, plain, tempDir } from './helpers.ts';

const field = (over: Partial<FormField>): FormField => ({ key: 'k', handle: 'h', label: 'Question', type: 'text', required: true, options: [], current: '', context: '', ...over });
const says = (over: Partial<Proposal>): Proposal => ({ key: 'k', value: 'x', source: 'resume', sure: true, agreement: false, sensitivity: 'none', ...over });

describe('what may be answered without asking', () => {
  it.each(['What is your desired salary?', 'Are you a veteran?', 'Will you require visa sponsorship?', 'Gender'])('never guesses: %s', label => {
    expect(decide(field({ label }), 0, says({}), [])).toMatchObject({ value: '', open: true });
  });
  it('uses a saved answer for a legal question, but not one set to always ask', () => {
    const own = { id: 's', group: 'work' as const, question: 'Can you legally work in the US?', value: 'Yes', alwaysAsk: false };
    const f = field({ label: 'Are you legally authorized to work?', options: ['Yes', 'No'], type: 'radio' });
    const p = says({ value: 'Yes', source: 'saved', savedId: 's' });
    expect(decide(f, 0, p, [own])).toMatchObject({ value: 'Yes', source: 'saved' });
    expect(decide(f, 0, p, [{ ...own, alwaysAsk: true }])).toMatchObject({ value: '', open: true });
    expect(decide(f, 0, { ...p, savedId: 'made-up' }, [own])).toMatchObject({ value: '', open: true });
  });
  it('asks to check a legal answer when the choice says less than the person did', () => {
    const own = { id: 's', group: 'work' as const, question: 'Will you need visa sponsorship?', value: 'No, not until 2028', alwaysAsk: false };
    const f = field({ label: own.question, options: ['Yes', 'No'], type: 'radio' });
    const p = says({ value: 'No', source: 'saved', savedId: 's' });
    expect(decide(f, 0, p, [own])).toMatchObject({ value: 'No', sure: false });
    expect(decide(f, 0, p, [{ ...own, value: 'Not sure yet' }])).toMatchObject({ value: '', open: true });
    expect(decide(f, 0, p, [{ ...own, value: 'no' }])).toMatchObject({ value: 'No', sure: true });
  });
  it('keeps a saved legal answer to the question it was given for', () => {
    const own = { id: 's', group: 'work' as const, question: 'Can you legally work in the US?', value: 'Yes', alwaysAsk: false };
    const name = { ...own, id: 'n', group: 'basics' as const, question: 'Full name', value: 'Maya Rao' };
    const yesNo = { options: ['Yes', 'No'], type: 'radio' as const };
    const ask = (label: string, savedId = 's', value = 'Yes') => decide(field({ label, ...yesNo }), 0, says({ value, source: 'saved', savedId }), [own, name]);
    expect(ask('Are you legally authorized to work in the United States?')).toMatchObject({ value: 'Yes', sure: true });
    expect(ask('Are you legally authorized to work in the United States?', 's', 'No')).toMatchObject({ value: 'Yes' }); // Your words, not Claude's.
    expect(ask('Will you need visa sponsorship?')).toMatchObject({ value: '', open: true });
    expect(ask('Will you need visa sponsorship?', 'n', 'No')).toMatchObject({ value: '', open: true });
    expect(ask('Are you legally authorized to work in Canada?')).toMatchObject({ value: '', open: true });
    expect(ask('Are you authorized to work in the US without sponsorship?')).toMatchObject({ value: '', open: true });
    expect(ask('Are you legally authorized to work in this country?')).toMatchObject({ value: 'Yes', sure: false });
  });
  it.each([
    ['Do you have a valid work visa?', 'Do you require visa sponsorship?'],
    ['What is your current salary?', 'What are your current salary expectations?'],
    ['Desired salary', 'Desired hourly pay rate'],
    ['Are you legally authorized to work in the US?', 'Are you legally authorized to work in Sweden?'],
    ['Are you legally authorized to work in the US?', 'Are you legally authorized to work within the Philippines?'],
  ])('"%s" does not answer "%s"', (question, asked) => {
    expect(coversSensitive(asked, { id: 's', group: 'work', question, value: 'x', alwaysAsk: false }).covers).toBe(false);
  });
  it.each([
    ['Will you need visa sponsorship, now or later?', 'Will you now or in the future require sponsorship for an employment visa (H-1B)?'],
    ['Salary you want', 'What are your salary expectations?'],
    ['Can you legally work in the US?', 'Are you authorized to work lawfully in the United States for Duolingo?'],
  ])('"%s" answers "%s"', (question, asked) => {
    expect(coversSensitive(asked, { id: 's', group: 'work', question, value: 'x', alwaysAsk: false }).covers).toBe(true);
  });
  it('does not take a legal answer or a default choice from the site as settled', () => {
    const f = { type: 'select' as const, options: ['No', 'Yes'], current: 'No' };
    expect(decide(field({ ...f, label: 'Do you require sponsorship?', required: false }), 0, undefined, [])).toMatchObject({ value: '', open: true });
    expect(decide(field({ ...f, label: 'Do you know SAS?' }), 0, undefined, [])).toMatchObject({ value: 'No', source: 'site', sure: false });
    expect(decide(field({ ...f, label: 'Do you know SAS?' }), 0, says({ value: 'Yes' }), [])).toMatchObject({ value: 'Yes', source: 'resume' });
  });
  it('types a plain number where the form wants one', () => {
    const own = { id: 's', group: 'work' as const, question: 'Salary you want', value: '$120,000', alwaysAsk: false };
    const f = field({ label: 'Desired salary', type: 'number' });
    const p = says({ source: 'saved', savedId: 's' });
    expect(decide(f, 0, p, [own])).toMatchObject({ value: '120000' });
    expect(decide(f, 0, p, [{ ...own, value: '120k' }])).toMatchObject({ value: '120000' });
    expect(decide(f, 0, p, [{ ...own, value: 'Open to talk' }])).toMatchObject({ value: '', open: true });
  });
  it('never signs or certifies, even in a text box', () => {
    expect(decide(field({ label: 'Signature' }), 0, says({ value: 'Maya Rao' }), [])).toMatchObject({ agreement: true, value: '' });
    expect(decide(field({ label: 'Type your name below' }), 0, says({ value: 'Maya Rao', agreement: true }), [])).toMatchObject({ agreement: true, value: '' });
    expect(decide(field({ label: 'I have read the Code of Conduct', type: 'checkbox' }), 0, says({ value: 'Yes' }), [])).toMatchObject({ value: '', open: true });
    expect(decide(field({ label: 'I live near an office', type: 'checkbox' }), 0, says({ value: 'Yes' }), [])).toMatchObject({ value: '', open: true });
  });
  it('finds agreements and private questions in the choices too', () => {
    const pick = (over: Partial<FormField>, value: string) => decide(field(over), 0, says({ value }), []);
    expect(pick({ label: 'Applicant statement', type: 'radio', options: ['I agree to the arbitration terms', 'I do not agree'] }, 'I agree to the arbitration terms')).toMatchObject({ agreement: true, value: '', open: true });
    expect(pick({ label: 'Before you apply', type: 'checkboxes', options: ['I certify this is true', 'I consent to a credit check'] }, 'I certify this is true')).toMatchObject({ agreement: true, value: '', open: true });
    expect(pick({ label: 'Status', type: 'radio', options: ['I am a US citizen', 'I have a work visa'] }, 'I am a US citizen')).toMatchObject({ sensitivity: 'legal', value: '', open: true });
    expect(pick({ label: 'Tools you use', type: 'checkboxes', options: ['SQL', 'Excel', 'R'] }, 'SQL\nR')).toMatchObject({ value: 'SQL\nR', open: false });
  });
  it('keeps private answers to private questions, and never shows them to Claude', async () => {
    const own = { id: 's', group: 'work' as const, question: 'Do you have a disability?', value: 'Yes, I have a disability', alwaysAsk: false };
    expect(decide(field({ label: 'Referral code' }), 0, says({ value: own.value, source: 'saved', savedId: 's' }), [own])).toMatchObject({ value: '', open: true });
    expect(decide(field({ label: own.question }), 0, says({ value: '', source: 'saved', savedId: 's' }), [own])).toMatchObject({ value: own.value, source: 'saved', open: false });
    let prompt = '';
    const ai = { ...fakeAi, ask: async (o: Parameters<typeof fakeAi.ask>[0]) => { prompt = o.prompt; return { answers: [] }; } } as unknown as typeof fakeAi;
    await proposeAnswers(ai, { job: job('https://x.example/1'), resume: 'Maya', saved: [own, { ...own, id: 'c', question: 'Where are you based?', value: 'Indianapolis' }], fields: [] });
    expect(prompt).toContain('Indianapolis');
    expect(prompt).toContain('Do you have a disability?');
    expect(prompt).not.toContain(own.value);
  });
  it('never ticks an agreement, whatever the AI says', () => {
    const f = field({ label: 'I agree to the terms', type: 'checkbox', current: 'Yes' });
    expect(decide(f, 0, says({ value: 'Yes' }), [])).toMatchObject({ agreement: true, value: '', open: true });
  });
  it('does not make up facts as written text', () => {
    expect(decide(field({ type: 'select', options: ['Yes', 'No'] }), 0, says({ value: 'Yes', source: 'written' }), [])).toMatchObject({ value: '' });
    expect(decide(field({ type: 'textarea' }), 0, says({ source: 'written' }), [])).toMatchObject({ sure: false, source: 'ai_written' });
  });
  it('notices a changed agreement or a missing option', () => {
    const agreed = { ...decide(field({ label: 'I agree', type: 'checkbox', context: 'Old text' }), 0, undefined, []), value: 'Yes', open: false };
    expect(changedSinceReview(field({ label: 'I agree', type: 'checkbox', context: 'Old  text' }), agreed)).toBe(false);
    expect(changedSinceReview(field({ label: 'I agree', type: 'checkbox', context: 'New text' }), agreed)).toBe(true);
    expect(changedSinceReview(field({}), undefined)).toBe(true);
  });
  it('sorts questions', () => {
    expect(sensitivityOf('Years using SQL')).toBe('none');
    expect(sensitivityOf('What languages do you use?')).toBe('none');
    expect(isAgreement('AI Policy for Application')).toBe(true);
    expect(isAgreement('Highest degree')).toBe(false);
  });
});

describe('buttons and options', () => {
  const b = (...t: string[]) => t.map((text, i) => ({ handle: String(i), text, link: false, sends: true }));
  it('never takes a sending button for a next button', () => {
    expect(findNext(b('Continue and submit', 'Submit application', 'Send'))).toBeUndefined();
    expect(findNext(b('Back', 'Save and continue'))?.text).toBe('Save and continue');
    expect(findSubmit(b('Back', 'Submit application'))?.text).toBe('Submit application');
  });
  it('picks the button that sends the application', () => {
    expect(findSubmit(b('Submit application', 'Save and finish later'))?.text).toBe('Submit application');
    expect(findSubmit(b('Submit', 'Send me a copy', 'Send code'))?.text).toBe('Submit');
    expect(findSubmit(b('Save and finish later'))).toBeUndefined();
  });
  it('matches only clear options', () => {
    expect(matchOption(['Yes', 'No'], 'yes')).toBe('Yes');
    expect(matchOption(['Male', 'Female'], 'male')).toBe('Male');
    expect(matchOption(["Master's degree", 'Bachelor'], "Master's")).toBe("Master's degree");
    expect(matchOption(['Yes, now', 'Yes, later'], 'Yes')).toBeUndefined();
    expect(matchOption(['Yes', 'No'], 'Yes, I am authorized')).toBe('Yes');
  });
  it.each(['Not now, but I will need it later', 'Not sure yet', 'None', 'Not to say', 'Yesterday'])('does not take the start of a word for an answer: %s', value => {
    expect(matchOption(['Yes', 'No'], value)).toBeUndefined();
  });
  it('does not take a whole word for part of one', () => {
    expect(matchOption(['Yes', 'None of these'], 'No')).toBeUndefined();
    expect(matchOption(['10 years', '3 years'], '1')).toBeUndefined();
  });
});

describe('job limits', () => {
  const want: Want = { titles: ['data analyst', 'analytics'], avoid: ['senior'], search: '', places: ['indianapolis'], placeSearch: '', remoteOk: true, lowestYearlyPay: 70_000 };
  const listing = (over: Partial<Listing>): Listing => ({ id: '1', title: 'Data Analyst', company: 'A', place: 'Remote', pay: '', site: 'Greenhouse', url: '', description: '', postedAt: null, ...over });
  it('checks title, place and pay', () => {
    expect(titleFits('Data Analyst II', want)).toBe(true);
    expect(titleFits('Senior Data Analyst', want)).toBe(false);
    expect(withinLimits(listing({}), want)).toBe(true);
    expect(withinLimits(listing({ place: 'Remote, India' }), want)).toBe(false);
    expect(withinLimits(listing({ place: 'Boston, MA' }), want)).toBe(false);
    expect(withinLimits(listing({ pay: '$50,000 to $60,000' }), want)).toBe(false);
    expect(topYearlyPay('$82K/yr - $98K/yr')).toBe(98_000);
    expect(topYearlyPay('$40 an hour')).toBe(83_200);
    expect(topYearlyPay('$39 to $46')).toBe(95_680);
  });
});

describe('storage and log', () => {
  it('saves, reloads, and sets an unreadable file aside', () => {
    const file = join(tempDir(), 'a.bin');
    openDoc(file, plain, { n: 1 }, () => undefined).update(d => ({ n: d.n + 1 }));
    expect(openDoc(file, plain, { n: 1 }, () => undefined).get().n).toBe(2);
    writeFileSync(file, 'broken');
    let told = false;
    expect(openDoc(file, plain, { n: 1 }, () => { told = true; }).get().n).toBe(1);
    expect(told).toBe(true);
  });
  it('keeps answers out of error text', () => {
    expect(safeError(new Error('fill("maya.rao@example.com") failed for me@x.com\nCall log'))).not.toMatch(/maya|me@x/);
  });
});

describe('samePlace', () => {
  it.each([
    ['Indianapolis, IN, USA', 'Indianapolis, Indiana, United States', true],
    ['Indianapolis, Indiana', 'Indianapolis, IN', true],
    ['Stockholm, Sweden', 'Stockholm, Sweden', true],
    ['Springfield, IL, USA', 'Springfield, Missouri, United States', false],
    ['Springfield, IL, USA', 'Springfield', false], // Could be another Springfield.
    ['Paris, TX, USA', 'Paris, France', false],
    ['Indianapolis Airport, IN, USA', 'Indianapolis, Indiana', false],
  ])('%s for someone in %s: %s', (option, value, same) => expect(samePlace(option, value)).toBe(same));
});

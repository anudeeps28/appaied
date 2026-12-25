#!/usr/bin/env node
// Stands in for the claude command: same arguments in, same shape of reply out. Never contacts anything.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const signedIn = process.env.APPAIED_FAKE_SIGNED_IN; // A file that is there once the person has signed in.
if (process.argv[3] === 'login') { setTimeout(() => { writeFileSync(signedIn, ''); process.exit(0); }, 1500); await new Promise(() => undefined); }
if (process.argv[2] === 'auth') { console.log(JSON.stringify({ loggedIn: existsSync(signedIn), subscriptionType: 'max' })); process.exit(0); }
const prompt = readFileSync(0, 'utf8');
const between = tag => JSON.parse(new RegExp(`<${tag}>(.*?)</${tag}>`, 's').exec(prompt)[1]);
const reply = data => console.log(JSON.stringify({ is_error: false, result: '', structured_output: data }));
if (prompt.includes('list the basics')) reply({ basics: [['Full name', 'Maya Rao'], ['Email', 'maya.rao@example.com'], ['Phone', '(317) 555-0142'], ['Highest degree', "Master's"]].map(([question, value]) => ({ question, value })), jobs: ['Data Analyst, Riverbend Clinic', 'Research Assistant, Indiana University'], schools: ['Master of Science in data science, Indiana University'], skills: ['SQL', 'Python', 'Power BI', 'Excel'], kind: 'Data analyst or reporting analyst', place: 'Indianapolis, Indiana' });
else if (prompt.includes('<wanted>') && prompt.includes('placeSearch')) reply({ titles: ['data analyst', 'analyst'], avoid: ['senior', 'staff', 'principal', 'director', 'lead', 'manager'], search: 'data analyst', places: ['indianapolis'], placeSearch: 'United States', remoteOk: true, lowestYearlyPay: 70000 });
else if (prompt.includes('<listings>')) reply({ jobs: between('listings').map((l, i) => ({ id: l.id, score: 90 - i * 5, why: 'SQL and dashboards. Close to what you asked for.', summary: `Practice summary for ${l.title}.`, pay: l.pay, fits: ['SQL is the main tool', 'Asks for 2 years'], gaps: ['On site two days a week'] })) });
else if (prompt.includes('Write the cover letter')) reply({ letter: 'Dear team,\n\nI build reports that people use, and I would like to do that with you.\n\nI have two years of SQL work behind me.\n\nMaya Rao' });
else {
  const saved = between('saved');
  const pick = label => {
    const hit = saved.find(s => s.question.toLowerCase() === label.toLowerCase());
    if (hit) return { value: hit.value, source: 'saved', savedId: hit.id, sure: true };
    if (/why/i.test(label)) return { value: 'I want my reports to help care teams act sooner.', source: 'written', sure: false };
    const fact = [[/full name/i, 'Maya Rao'], [/first/i, 'Maya'], [/last/i, 'Rao'], [/email/i, 'maya.rao@example.com'], [/degree/i, "Master's"]].find(([r]) => r.test(label));
    return fact ? { value: fact[1], source: 'resume', sure: true } : { value: '', source: 'unknown', sure: false };
  };
  reply({ answers: between('form').map(f => ({ key: f.key, agreement: false, sensitivity: 'none', suggestions: [], ...pick(f.label) })) });
}

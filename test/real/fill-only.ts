/**
 * Fills in real Greenhouse forms with a made-up person, using the real Claude Code, and stops there.
 * It never calls submit. Run: node test/real/fill-only.ts [Greenhouse board or form link ...]
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAi } from '../../src/ai/index.ts';
import { createApplications } from '../../src/applications/index.ts';
import { createBrowser } from '../../src/browser/index.ts';
import { formUrl } from '../../src/jobs/greenhouse.ts';
import { createLog, type Application, type Settings } from '../../src/shared/index.ts';
import { fakeProfile, job, plain, tempDir } from '../helpers.ts';

const TEXT = 'Maya Rao. Indianapolis, Indiana, United States. maya.rao@example.com. (317) 555-0142. Data Analyst at Riverbend Clinic, 2 years: SQL, Python, Power BI, weekly patient flow reports. Research intern, Alder University, 1 year. Master of Science in Data Science, Alder University, 2024. Bachelor of Science in Statistics, Alder University, 2022.';
const boards = process.argv.slice(2);
const dir = tempDir();
const log = createLog(join(dir, 'log'));
const ai = createAi({ workDir: join(dir, 'claude'), log });
const browser = createBrowser({ profileDir: join(dir, 'chrome'), log, headless: true });
const started = Date.now();

async function find(board: string): Promise<{ title: string; url: string }> {
  if (board.startsWith('https://')) return { title: 'Data Analyst', url: board };
  const { jobs } = await (await fetch(`https://boards-api.greenhouse.io/v1/boards/${board}/jobs`)).json() as { jobs: { id: number; title: string }[] };
  const pick = jobs.find(j => /analyst|data/i.test(j.title)) ?? jobs[0]!;
  return { title: pick.title, url: formUrl(board, pick.id) };
}

async function one(board: string): Promise<string> {
  const { title, url } = await find(board);
  const own = tempDir();
  const base = fakeProfile(own);
  const profile = { ...base, resume: () => ({ ...base.resume()!, text: TEXT }), settings: () => ({ ...base.settings(), coverLetterStyle: 'Short and plain' }) as Settings };
  const apps = createApplications({ dir: own, cipher: plain, ai, browser, profile, log, gapMs: 0, makeLetter: async (t, n) => { const p = join(own, `${n}.pdf`); writeFileSync(p, t); return p; } });
  apps.add([{ ...job(url), title, company: board.startsWith('https://') ? new URL(board).pathname.split('/')[1]! : board, description: '' }]);
  const id = apps.list()[0]!.id;
  let app: Application;
  do { await new Promise(r => setTimeout(r, 300)); app = apps.list().find(a => a.id === id)!; }
  while ((['approved', 'filling'].includes(app.state)) && Date.now() - started < 110_000);
  const rows = app.answers.map(a => `   ${a.open ? '?' : a.sure ? ' ' : '~'} [${a.type}${a.agreement ? ', agreement' : ''}${a.sensitivity === 'none' ? '' : `, ${a.sensitivity}`}] ${a.label.slice(0, 80)} = ${a.value.replace(/\s+/g, ' ').slice(0, 70)} (${a.source})`);
  return [`## ${title} — ${url}`, `   ${app.state} ${app.error} after ${Math.round((Date.now() - started) / 1000)} s`, ...rows].join('\n');
}

const results = await Promise.all(boards.map(b => one(b).catch((e: unknown) => `## ${b}: ${String(e)}`)));
console.log(results.join('\n\n'));
console.log(log.read().split('\n').filter(l => l.includes('error') || l.includes('stopped')).join('\n'));
await browser.close();
process.exit(0);

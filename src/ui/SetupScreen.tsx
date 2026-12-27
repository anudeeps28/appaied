import { useState } from 'react';
import type { AppView, Settings } from '../shared/index.ts';
import { AiStep } from './AiStep.tsx';
import { api, did } from './api.ts';
import { Brand } from './Brand.tsx';
import { ResumeStep } from './ResumeStep.tsx';
import { SitesStep } from './SitesStep.tsx';

const STEPS = ['Connect Claude', 'Choose job sites', 'Add your resume', 'Say what you want'];
const HEADS: [string, string][] = [
  ['Connect Claude', 'Claude reads your resume and writes your answers. It runs on your own Claude account, so we never charge you for it.'],
  ['Where should I look for jobs?', 'I work in my own Chrome window. You sign in there yourself, and I never see your passwords.'],
  ['Add your resume', "I use it to fill in your forms. I'll show you everything I find in it."],
  ['What job do you want?', 'You can change this any time.'],
];

type Want = Pick<Settings, 'kind' | 'place' | 'lowestPay' | 'dailyLimit'>;
function WantStep({ want, set, suggested, view }: { want: Want; set: (w: Partial<Want>) => void; suggested: boolean; view: AppView }) {
  return (
    <div className="stack" style={{ gap: 18 }}>
      {suggested && <p className="found" role="status"><b>I filled this in from your resume.</b> Change it, or just continue.</p>}
      <div><label className="label" htmlFor="w1">What kind of work?</label><input id="w1" className="field" value={want.kind} placeholder="Data analyst or research data" onChange={e => set({ kind: e.target.value })} /></div>
      <div className="halves" style={{ gap: 18 }}>
        <div><label className="label" htmlFor="w2">Where? (optional)</label><input id="w2" className="field" value={want.place} placeholder="Indianapolis or remote" onChange={e => set({ place: e.target.value })} /></div>
        <div><label className="label" htmlFor="w3">Lowest pay you'd take (optional)</label><input id="w3" className="field" value={want.lowestPay} placeholder="$70,000" onChange={e => set({ lowestPay: e.target.value })} /></div>
      </div>
      <div><label className="label" htmlFor="w4">Most applications a day: {want.dailyLimit}</label><input id="w4" type="range" min={1} max={20} value={want.dailyLimit} style={{ width: '100%', height: 32, accentColor: '#0B6B57' }} onChange={e => set({ dailyLimit: Number(e.target.value) })} /></div>
      {view.canReport && <label className="check"><input type="checkbox" checked={view.settings.sendReports} onChange={e => void api.changeSettings({ sendReports: e.target.checked })} /><span>Send a report to the makers of AppAIed when something breaks. It says what failed, never your resume, your answers or where you applied.</span></label>}
    </div>
  );
}

const CLAUDE_TODO: Partial<Record<AppView['ai']['state'], string>> = {
  checking: 'I’m looking for Claude Code on this computer.', sign_in: 'Press Sign in above.', signing_in: 'Finish signing in to Claude in your browser.',
  missing: 'Press Install Claude Code above.', installing: 'Wait for Claude Code to finish installing.', outdated: 'Press Update Claude Code above.', broken: 'Press Install Claude Code above.',
};

/** What the person has to do before each step is finished, or an empty string. */
function missing(step: number, view: AppView, want: Want): string {
  const { ai, resume, reading } = view;
  if (step === 0) return ai.state === 'ready' || ai.state === 'limit' ? '' : CLAUDE_TODO[ai.state] ?? '';
  if (step === 1) return view.chromeFound ? '' : 'I need Google Chrome on this computer to fill in forms.';
  if (step === 2) {
    if (reading.startedAt !== null) return 'I’m still reading your resume.';
    if (!resume) return 'Choose your resume file first.';
    return resume.facts || (view.settings.setupDone && !reading.error) ? '' : 'I haven’t read your resume yet. Try again, or fill it in yourself.';
  }
  return want.kind.trim() ? '' : 'Type the kind of work you want.';
}

export function SetupScreen({ view, done }: { view: AppView; done: () => void }) {
  const [step, setStep] = useState(0);
  const [edited, setEdited] = useState<Partial<Want>>({});
  const { kind, place, lowestPay, dailyLimit, setupDone } = view.settings;
  const facts = view.resume?.facts;
  const fromResume = !setupDone && !kind && Boolean(facts?.kind);
  const want: Want = { kind: kind || facts?.kind || '', place: place || (setupDone ? '' : facts?.place) || '', lowestPay, dailyLimit, ...edited };
  const [title, text] = HEADS[step]!;
  const todo = missing(step, view, want);
  const finish = async (): Promise<void> => {
    const described = [want.kind.trim(), want.place.trim(), want.lowestPay.trim() && `${want.lowestPay.trim()} or more`].filter(Boolean).join(', ');
    const same = setupDone && want.kind === kind && want.place === place && want.lowestPay === lowestPay;
    if (!await did('changeSettings', { ...want, ...(same ? {} : { want: described }), setupDone: true })) return;
    if (!setupDone) void api.checkNow();
    done();
  };
  return (
    <div className="app setup">
      <nav className="rail" aria-label="Setup steps"><Brand /><p className="lead">I fill in the job forms. You say when to send.</p>
        {STEPS.map((label, i) => <button key={label} className="nav" aria-current={i === step ? 'page' : undefined} disabled={!setupDone && i > step} onClick={() => setStep(i)}>{i + 1}. {label}</button>)}
      </nav>
      <main className="page" key={step}>
        <div>{!setupDone && <p className="meta" style={{ marginBottom: 8 }}>Step {step + 1} of {STEPS.length}</p>}<h1>{title}</h1><p className="muted" style={{ marginTop: 10, fontSize: 16 }}>{text}</p></div>
        {step === 0 && <AiStep view={view} />}{step === 1 && <SitesStep view={view} />}{step === 2 && <ResumeStep view={view} />}
        {step === 3 && <WantStep want={want} suggested={fromResume} view={view} set={change => setEdited({ ...edited, ...change })} />}
        {todo && <div className="notice"><span role="status"><b>To continue:</b> {todo}</span>{step === 1 && <button className="plain" onClick={() => void api.openHelp('chrome')}>Get Chrome</button>}</div>}
        <div className="row">
          <button className="primary" disabled={todo !== ''} onClick={() => (step < 3 ? setStep(step + 1) : void finish())}>{step < 3 ? 'Continue' : setupDone ? 'Save' : 'Find my first jobs'}</button>
          {step > 0 && <button className="plain" onClick={() => setStep(step - 1)}>Back</button>}
          {setupDone && <button className="plain" onClick={done}>Close setup</button>}
        </div>
      </main>
    </div>
  );
}

import { useState } from 'react';
import type { AppView, Settings } from '../shared/index.ts';
import { api } from './api.ts';
import { Brand } from './Brand.tsx';

const STEPS = ['Your AI', 'Your sites', 'Your resume', 'Your job'];
const HEADS: [string, string][] = [
  ['Connect your AI', 'I use the Claude Code you already have. It runs on your own account, so we never charge you for AI.'],
  ['Which sites should I use?', 'I work in my own Chrome window, where you sign in to each site once. I never see or store your passwords.'],
  ['Add your resume', 'I read it once to fill in the basics. You can fix anything I get wrong.'],
  ['What are you looking for?', 'Plain words are fine. You can change this any time.'],
];

function AiStep({ view }: { view: AppView }) {
  const { state } = view.ai;
  const [sub, tag] = {
    ready: ['Found on this computer', 'Ready'], sign_in: ['Found on this computer. Open it and sign in, then check again.', 'Sign in needed'],
    missing: ['Not on this computer yet', 'Not found'], limit: ['Your plan limit is reached for now', 'Limit reached'], checking: ['Looking for it…', ''],
  }[state] as [string, string];
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className={`option ${state === 'ready' ? 'on' : ''}`}><span className="grow"><b>Claude Code</b><span className="muted">{sub}</span></span><span className={`tag ${state === 'ready' ? 'good' : ''}`} role="status">{tag}</span></div>
      {state !== 'ready' && <div className="row"><button className="plain" onClick={() => void api.openHelp('claude')}>How to install it</button><button className="plain" onClick={() => void api.checkAi()}>Check again</button></div>}
      <p className="meta">Works with a paid Claude plan or your own API key, whichever Claude Code is signed in with. It reads your resume and answers to fill in forms.</p>
    </div>
  );
}

function SitesStep({ view }: { view: AppView }) {
  const { sites, riskAccepted } = view.settings;
  const turn = (site: keyof Settings['sites'], on: boolean): void => void api.changeSettings({ sites: { ...sites, [site]: on } });
  const row = (site: keyof Settings['sites'], name: string, sub: string, locked: boolean) => (
    <label className={`option ${sites[site] ? 'on' : ''}`}><input type="checkbox" checked={sites[site]} disabled={locked} onChange={e => turn(site, e.target.checked)} /><span className="grow"><b>{name}</b><span className="muted">{sub}</span></span></label>
  );
  return (
    <div className="stack" style={{ gap: 10 }}>
      {!view.chromeFound && <div className="notice"><span>I need Google Chrome on this computer.</span><button className="plain" onClick={() => void api.openHelp('chrome')}>Get Chrome</button></div>}
      {row('greenhouse', 'Greenhouse', 'Openings from a list of companies. No sign-in needed.', false)}
      <div className="question" style={{ gap: 8 }}>
        <h3 style={{ fontSize: 17 }}>Before you turn on LinkedIn or Indeed</h3>
        <p>Their rules don't allow automated tools. If you apply there through me, they could limit or close your account, even though you check every application yourself.</p>
        <label className="check"><input type="checkbox" checked={riskAccepted} onChange={e => void api.changeSettings(e.target.checked ? { riskAccepted: true } : { riskAccepted: false, sites: { ...sites, linkedin: false, indeed: false } })} />I understand the risk to my accounts</label>
      </div>
      {row('linkedin', 'LinkedIn', 'I search without signing in, at most 4 times a day. Applying there needs your sign-in.', !riskAccepted)}
      {sites.linkedin && <div><button className="plain" onClick={() => void api.signInTo('linkedin')}>Sign in to LinkedIn</button></div>}
      {row('indeed', 'Indeed', "I search through Indeed's own connector for Claude.", !riskAccepted)}
      {sites.indeed && <div className="row"><button className="plain" onClick={() => void api.openHelp('connect_indeed')}>Connect Indeed to Claude</button><button className="plain" onClick={() => void api.signInTo('indeed')}>Sign in to Indeed</button></div>}
    </div>
  );
}

function ResumeStep({ view, busy, pick }: { view: AppView; busy: boolean; pick: () => void }) {
  const { resume } = view;
  return (
    <div className="drop"><div style={{ fontSize: 18, fontWeight: 650 }}>{resume?.name ?? 'Add your resume here'}</div><div className="muted" role="status">{busy ? 'Reading it…' : resume?.summary ?? 'PDF or Word file'}</div>
      <button className="plain" disabled={busy} onClick={pick}>{resume ? 'Use a different file' : 'Choose a file'}</button></div>
  );
}

type Want = Pick<Settings, 'kind' | 'place' | 'lowestPay' | 'dailyLimit'>;
function WantStep({ want, set }: { want: Want; set: (w: Want) => void }) {
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div><label className="label" htmlFor="w1">What kind of work?</label><input id="w1" className="field" value={want.kind} placeholder="Data analyst or research data" onChange={e => set({ ...want, kind: e.target.value })} /></div>
      <div className="halves" style={{ gap: 18 }}>
        <div><label className="label" htmlFor="w2">Where?</label><input id="w2" className="field" value={want.place} placeholder="Indianapolis or remote" onChange={e => set({ ...want, place: e.target.value })} /></div>
        <div><label className="label" htmlFor="w3">Lowest pay you'd take</label><input id="w3" className="field" value={want.lowestPay} placeholder="$70,000" onChange={e => set({ ...want, lowestPay: e.target.value })} /></div>
      </div>
      <div><label className="label" htmlFor="w4">Most applications a day: {want.dailyLimit}</label><input id="w4" type="range" min={1} max={20} value={want.dailyLimit} style={{ width: '100%', height: 32, accentColor: '#0B6B57' }} onChange={e => set({ ...want, dailyLimit: Number(e.target.value) })} />
        <p className="meta">Fewer, better applications are less likely to get your account flagged.</p></div>
    </div>
  );
}

export function SetupScreen({ view, done }: { view: AppView; done: () => void }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const { kind, place, lowestPay, dailyLimit, setupDone } = view.settings;
  const [want, setWant] = useState<Want>({ kind, place, lowestPay, dailyLimit });
  const [title, text] = HEADS[step]!;
  const canGo = [view.ai.state === 'ready' || view.ai.state === 'limit', view.chromeFound, view.resume !== null && !busy, want.kind.trim() !== ''][step];
  const why = ['Claude Code needs to be ready first.', 'Install Chrome first.', busy ? 'This takes a few seconds.' : 'Add your resume first.', 'Say what kind of work you want.'][step];
  const pick = async (): Promise<void> => { setBusy(true); await api.chooseResume(); setBusy(false); };
  const finish = async (): Promise<void> => {
    const described = [want.kind.trim(), want.place.trim(), want.lowestPay.trim() && `${want.lowestPay.trim()} or more`].filter(Boolean).join(', ');
    const same = setupDone && want.kind === kind && want.place === place && want.lowestPay === lowestPay;
    await api.changeSettings({ ...want, ...(same ? {} : { want: described }), setupDone: true });
    if (!setupDone) void api.checkNow();
    done();
  };
  return (
    <div className="app setup">
      <nav className="rail" aria-label="Setup steps"><Brand /><p className="lead">I fill in the job forms. You say when to send.</p>
        {STEPS.map((label, i) => <button key={label} className="nav" aria-current={i === step ? 'page' : undefined} disabled={!setupDone && i > step} onClick={() => setStep(i)}>{i + 1}. {label}</button>)}
      </nav>
      <main className="page">
        <div><h1>{title}</h1><p className="muted" style={{ marginTop: 10, fontSize: 16 }}>{text}</p></div>
        {step === 0 && <AiStep view={view} />}{step === 1 && <SitesStep view={view} />}{step === 2 && <ResumeStep view={view} busy={busy} pick={() => void pick()} />}{step === 3 && <WantStep want={want} set={setWant} />}
        <div className="row">
          <button className="primary" disabled={!canGo} onClick={() => (step < 3 ? setStep(step + 1) : void finish())}>{step < 3 ? 'Continue' : setupDone ? 'Save' : 'Find my first jobs'}</button>
          {step > 0 && <button className="plain" onClick={() => setStep(step - 1)}>Back</button>}
          {setupDone && <button className="plain" onClick={done}>Close setup</button>}
          {!canGo && <span className="meta">{why}</span>}
        </div>
      </main>
    </div>
  );
}

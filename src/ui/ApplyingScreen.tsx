import { useEffect, useState } from 'react';
import type { AppView } from '../shared/index.ts';
import { api, onPhone } from './api.ts';
import type { Screen } from './App.tsx';

type Mark = 'done' | 'now' | 'later';
function Step({ mark, title, text }: { mark: Mark; title: string; text: string }) {
  return (
    <li><svg role="img" aria-label={{ done: 'Done', now: 'Now', later: 'Not yet' }[mark]} width="22" height="22" viewBox="0 0 22 22">
      {mark === 'done' ? <><circle cx="11" cy="11" r="11" fill="#D6EEE5" /><path d="M6.500 11.300l3 3 6-6.300" fill="none" stroke="#0B6B57" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" /></>
        : <><circle cx="11" cy="11" r="9.500" fill="none" stroke={mark === 'now' ? '#0B6B57' : '#A9B8B2'} strokeWidth="2.500" />{mark === 'now' && <circle cx="11" cy="11" r="4.500" fill="#0B6B57" />}</>}</svg>
      <span><span style={{ fontWeight: 600 }}>{title}</span><span className="meta" style={{ display: 'block' }}>{text}</span></span></li>
  );
}

export function ApplyingScreen({ view, go }: { view: AppView; go: (s: Screen) => void }) {
  const [picture, setPicture] = useState('');
  useEffect(() => api.onPicture(setPicture), []);
  const { live, applications, settings } = view;
  const app = applications.find(a => a.id === live.applicationId);
  useEffect(() => setPicture(''), [live.applicationId]);
  const sending = app?.state === 'submitting';
  const you = live.mode === 'you';
  const paused = live.mode === 'paused' && !sending; // Pausing holds the queue. What the person said to send still goes.
  const queue = applications.filter(a => a.state === 'approved' && a.id !== app?.id).sort((a, b) => a.queuedAt - b.queuedAt);
  const waiting = applications.filter(a => a.state === 'needs_human');
  const full = live.startedToday >= settings.dailyLimit;
  const minutes = live.nextStartAt ? Math.ceil((live.nextStartAt - Date.now()) / 60_000) : 0;
  const [title, sub] = paused ? ['Paused', queue[0]?.error || 'Nothing is being typed. Your answers so far are saved.'] : you ? ['You have the browser', 'Type or click in the form. Hand it back when you are ready.']
    : sending ? ['Sending your application', 'I check the form is the same, then send what you approved.'] : app ? ['Filling in a form', onPhone() ? 'Your computer is doing this. It comes to your inbox before anything is sent.' : 'You can watch, pause or step in at any time.'] : ['Nothing being filled in', queue.length ? 'The next one starts soon.' : 'Pick some jobs and I will get going.'];
  const filled = app ? app.progress : { filled: 0, total: 0 };
  return (
    <main className="page">
      <div className="row spread" style={{ alignItems: 'flex-start', marginBottom: 22 }}><div><h1>{title}</h1><p className="muted" role="status" style={{ marginTop: 6 }}>{sub}</p></div>
        <div className="row" style={{ gap: 8 }}>{app && !sending && !onPhone() && <button className="plain" onClick={() => void api.takeOver(!you)}>{you ? 'Hand it back' : 'Take over'}</button>}{!sending && <button className="plain" onClick={() => void api.pause(!paused)}>{paused ? 'Carry on' : 'Pause'}</button>}</div></div>
      <div className="split">
        {!onPhone() && <section aria-label="Browser" className={`browser ${app ? (you ? 'you' : paused ? '' : 'run') : ''}`}>
          {app ? <><div className="address"><svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#50615B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 11h14v9H5zM8 11V8a4 4 0 018 0v3" /></svg><span>{live.url.replace(/^https?:\/\//, '')}</span><strong>{you ? 'You are typing' : paused ? 'Paused' : 'AppAIed is typing'}</strong></div>
            {picture ? <img src={`data:image/jpeg;base64,${picture}`} alt={`The ${app.job.title} form as it looks now`} /> : <p className="muted" style={{ padding: '80px 32px', textAlign: 'center' }}>{live.opened ? 'Reading the form and working out your answers…' : 'Opening the form…'}</p>}</>
            : <div style={{ padding: '70px 32px', textAlign: 'center' }}><p className="muted" style={{ marginBottom: 16 }}>The form shows here while I fill it in.</p><button className="plain" onClick={() => go('jobs')}>Find jobs</button></div>}
        </section>}
        <section aria-label="Progress" className="stack" style={{ flex: '1 1 280px', gap: 28 }}>
          {app && <div><h2 style={{ marginBottom: 4 }}>This application</h2><p className="muted" style={{ marginBottom: 14 }}>{app.job.title}, {app.job.company}</p><ol className="steps">
            <Step mark={live.opened ? 'done' : 'now'} title="Opened the form" text="In AppAIed's own browser" />
            <Step mark={live.resumeAdded ? 'done' : 'later'} title="Added your resume" text={live.resumeAdded ? app.resumeName : 'When the form asks for it'} />
            <Step mark={live.opened ? 'now' : 'later'} title="Filling in answers" text={filled.total ? `${filled.filled} of ${filled.total} fields` : 'Reading the form'} />
            <Step mark="later" title={sending ? 'Sending it' : 'Your check'} text={sending ? 'You approved this one' : 'Lands in your inbox'} /></ol></div>}
          <div><h2 style={{ marginBottom: 12 }}>Up next</h2><ul className="next">
            {queue.map((a, i) => <li key={a.id}><span style={{ fontWeight: 600 }}>{a.job.title}</span><span className="meta" style={{ display: 'block' }}>{a.job.company}{i === 0 && !paused ? (full && !a.resumed ? ', starts tomorrow' : a.resumed || minutes <= 0 ? ', starts soon' : `, starts in about ${minutes} min`) : ''}</span></li>)}
            {waiting.map(a => <li key={a.id}><span style={{ fontWeight: 600 }}>{a.job.title}</span><span className="meta" style={{ display: 'block' }}>{a.job.company}</span><span style={{ display: 'block', margin: '8px 0' }}><span className="yellow" style={{ fontSize: 14 }}>{a.error}</span></span><button className="plain" onClick={() => { void api.openInBrowser(a.id); go('inbox'); }}>Open and do it myself</button></li>)}
            {queue.length + waiting.length === 0 && <li className="muted">Nothing is waiting.</li>}</ul></div>
          <p className="meta">I've started {live.startedToday} of up to {settings.dailyLimit} forms today, with a gap between them.{!onPhone() && <> <button className="link" onClick={() => go('setup')}>Change limit</button></>}</p>
        </section>
      </div>
    </main>
  );
}

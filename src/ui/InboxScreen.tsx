import { useEffect, useState } from 'react';
import type { AppView } from '../shared/index.ts';
import { api, did, onPhone } from './api.ts';
import { ago, clock, inboxItems, plural, questionsOf, where, type Item, type ItemKind } from './format.ts';
import type { Screen } from './App.tsx';
import { keyOf, Review } from './Review.tsx';

type Did = 'submit' | 'answer' | 'apply' | 'skip' | 'drop' | 'marked' | 'retry';
type Act = (did: Did, worked: Promise<boolean>, remembered?: boolean) => void;
interface Done { item: Item; did: Did; remembered: boolean }
const DONE: Record<Did, [string, string]> = {
  submit: ['Application submitted', 'It is now in Applications, with a copy of every answer you sent.'],
  answer: ['Got it, finishing the form', 'You will see it here again for a last look before it goes out.'],
  apply: ['On it', 'I will fill in the form and bring it back here before anything is sent.'],
  skip: ['Skipped', "You won't see this job again, and I'll look for fewer like it."],
  drop: ['Left out', 'Nothing was sent to this company.'],
  marked: ['Marked as sent', 'It is now in Applications.'],
  retry: ['Trying again', 'It will come back here before anything is sent.'],
};
const FILTERS: [ItemKind | 'all', string][] = [['all', 'All'], ['ready', 'Ready'], ['question', 'Questions'], ['job', 'New jobs']];

function Question({ item, act }: { item: Item; act: Act }) {
  const app = item.app!;
  const [q] = questionsOf(app);
  const [value, setValue] = useState('');
  const [own, setOwn] = useState('');
  const [remember, setRemember] = useState(q?.sensitivity === 'none' || q?.sensitivity === 'legal');
  if (!q) return null;
  const answer = own.trim() || value;
  const choices = q.options.length ? q.options : q.suggestions;
  const many = q.type === 'checkboxes';
  const picked = value.split('\n').filter(Boolean);
  const pick = (o: string): void => { setOwn(''); setValue(many ? (picked.includes(o) ? picked.filter(x => x !== o) : [...picked, o]).join('\n') : o); };
  const send = async (): Promise<void> => {
    const keep = remember && !q.agreement;
    const sent = did('answer', app.id, keyOf(q), answer, keep);
    if (questionsOf(app).length === 1) act('answer', sent, keep);
  };
  const done = app.answers.filter(a => !a.open).length;
  return (
    <>
      <div className="body">
        <p>{q.agreement ? 'This page asks you to agree to something, and only you can do that.' : "I couldn't find this in your resume or your saved answers, so I stopped instead of guessing."}</p>
        <div className="question"><h3 id="q">{q.label}</h3>
          {q.agreement && <div className="legal" tabIndex={0}>{q.text}</div>}
          {choices.length > 12
            ? <select className="field" aria-labelledby="q" value={value} onChange={e => pick(e.target.value)}><option value="">Pick one</option>{choices.map(o => <option key={o}>{o}</option>)}</select>
            : <div role="group" aria-labelledby="q" className="row" style={{ gap: 8 }}>{(q.type === 'checkbox' ? ['Yes', ...(q.required ? [] : ['No'])] : choices).map(o => <button key={o} className="choice" aria-pressed={!own && picked.includes(o)} onClick={() => pick(o)}>{q.agreement && q.type === 'checkbox' ? 'I agree' : o}</button>)}</div>}
          {q.options.length === 0 && q.type !== 'checkbox' && <div><label className="label" htmlFor="own">{choices.length ? 'Or say it your way' : 'Your answer'}</label><input id="own" className="field" type={q.type === 'date' ? 'date' : 'text'} style={{ borderColor: '#A08C3C' }} value={own} onChange={e => setOwn(e.target.value)} /></div>}
          {!q.agreement && <label className="check"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />Use this answer next time a job asks</label>}
        </div>
        <p className="meta">{done} of {app.answers.length} fields are done. Once your questions are answered I finish the form, then it comes back here for a last look.</p>
      </div>
      <Foot main="Send answer" off={!answer} go={() => void send()} other="Don't apply" goOther={() => act('drop', did('drop', app.id))} hint={answer ? '' : 'Pick an answer or type your own.'} />
    </>
  );
}

function Foot({ main, off = false, go, other, goOther, hint, children }: { main: string; off?: boolean; go: () => void; other: string; goOther: () => void; hint: string; children?: React.ReactNode }) {
  return <footer className="foot"><button className="primary" disabled={off} onClick={go}>{main}</button>{children}<button className="plain" onClick={goOther}>{other}</button><span className="meta grow" role="status">{hint}</span></footer>;
}

function Ready({ item, act }: { item: Item; act: Act }) {
  const app = item.app!;
  const busy = app.state === 'submitting';
  const open = app.answers.filter(a => a.open).length;
  return (
    <>
      <div className="body">
        {app.formChanged && <p className="notice">The form or your resume changed after you checked it, so I didn't send it. Please look again.</p>}
        <p>The form is filled in. Check the answers, change anything you like, then submit. <span className="yellow">Yellow</span> means it needs your eye.</p>
        <Review app={app} disabled={busy} />
      </div>
      <footer className="foot">
        <button className="primary" disabled={busy || open > 0} onClick={() => act('submit', did('submit', app.id))}>{busy ? 'Submitting…' : 'Submit application'}</button>
        <button className="plain" disabled={busy} onClick={() => act('drop', did('drop', app.id))}>Don't send</button>
        <span className="meta grow" role="status">{busy ? 'Reopening the form and sending your answers.' : open ? `${plural(open, 'thing')} above still ${open === 1 ? 'needs' : 'need'} you.` : 'This sends it to the company.'}</span>
      </footer>
    </>
  );
}

function NewJob({ item, act, go }: { item: Item; act: Act; go: (s: Screen) => void }) {
  const { job } = item;
  return (
    <>
      <div className="body">
        <p style={{ maxWidth: 'none', padding: '12px 16px', background: 'var(--selected)', borderRadius: 10 }}>I found this on my {clock(job.foundAt)} check. It fits what you asked me to look for. <button className="link" onClick={() => go('jobs')}>Change what I look for</button></p>
        <p style={{ fontSize: 16 }}>{job.summary}</p>
        {onPhone() && /^https?:/.test(job.url) && <p><a href={job.url} target="_blank" rel="noreferrer">See the job post</a></p>}
        <div className="halves"><div><h3>Why it fits</h3><ul className="points">{job.fits.map(x => <li key={x}>{x}</li>)}</ul></div>{job.gaps.length > 0 && <div><h3>Worth knowing</h3><ul className="points">{job.gaps.map(x => <li key={x}>{x}</li>)}</ul></div>}</div>
      </div>
      <Foot main="Yes, apply" go={() => act('apply', did('applyTo', [job.id]))} other="Skip" goOther={() => act('skip', did('skipJob', job.id))} hint="" />
    </>
  );
}

function Help({ item, act }: { item: Item; act: Act }) {
  const app = item.app!;
  const drop = (): void => act('drop', did('drop', app.id));
  const atHome = onPhone(); // The page that waits is open in Chrome on the computer.
  const waiting = app.state === 'needs_human' && (app.humanReason === 'sign_in' || app.humanReason === 'human_check');
  const advice = waiting && atHome ? 'This one needs your computer. Open AppAIed there and do it. I keep your answers until then.'
    : app.duringSubmit ? 'Open the page and do the check. Then come back and tell me, and I send it.'
    : app.humanReason === 'sign_in' ? 'Open the page and sign in, or create an account with a password only you know. Then come back and tell me.'
      : app.humanReason === 'human_check' ? 'Open the page and do the check. Then come back and tell me.'
        : app.maybeSent ? 'Look for a confirmation email, or open the site and check.' : 'Your answers are below, ready to copy if you want to finish it yourself.';
  return (
    <>
      <div className="body"><div className="question" style={{ gap: 8 }}><h3>{app.error || item.ask}</h3><p>{advice}</p></div>{!waiting && app.answers.length > 0 && <Review app={app} disabled={app.state !== 'failed'} />}</div>
      <footer className="foot">
        {waiting && !atHome && <button className="primary" onClick={() => void api.openInBrowser(app.id)}>Open the page</button>}
        {waiting && !atHome && <button className="plain" onClick={() => act(app.duringSubmit ? 'submit' : 'retry', did('handBack', app.id))}>{app.duringSubmit ? "I've done it, send it" : "I've done it, carry on"}</button>}
        {!waiting && <button className="primary" onClick={() => void api.openInBrowser(app.id)}>Open and do it myself</button>}
        {!waiting && <button className="plain" onClick={() => act('marked', did('markSent', app.id))}>It was sent</button>}
        {!waiting && <button className="plain" onClick={() => act('retry', did('retry', app.id))}>{app.maybeSent || app.pressed ? "It wasn't sent, try again" : 'Try again'}</button>}
        <button className="plain" onClick={drop}>Don't apply</button>
      </footer>
    </>
  );
}

function DonePanel({ done, items, next, undo, go }: { done: Done; items: Item[]; next: (id: string) => void; undo: () => void; go: (s: Screen) => void }) {
  const [title, text] = DONE[done.did];
  const first = items.find(i => i.id !== done.item.id);
  return (
    <>
      <div className="body" role="status" style={{ gap: 10, paddingTop: 12 }}>
        <svg aria-hidden width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="22" fill="#D6EEE5" /><path d="M13 22.500l6.500 6.500L31.500 16.500" fill="none" stroke="#0B6B57" strokeWidth="3.200" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <h3 style={{ fontSize: 21 }}>{title}</h3><p className="muted">{text}{done.remembered ? ' Your answer is saved for next time.' : ''}</p>
      </div>
      <footer className="foot"><button className="primary" onClick={() => (first ? next(first.id) : go('applications'))}>{first ? 'Next in inbox' : 'See applications'}</button>
        {(done.did === 'skip' || done.did === 'drop' || done.did === 'apply') && <button className="plain" onClick={undo}>Undo</button>}</footer>
    </>
  );
}

export function InboxScreen({ view, go }: { view: AppView; go: (s: Screen) => void }) {
  const [filter, setFilter] = useState<ItemKind | 'all'>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const phone = onPhone();
  const [reading, setReading] = useState(false); // On a phone: the list or one item, never both.
  useEffect(() => { const back = (): void => setReading(false); window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back); }, []);
  const items = inboxItems(view);
  const shown = items.filter(i => filter === 'all' || i.kind === filter || (filter === 'ready' && i.kind === 'help'));
  const current = items.find(i => i.id === selected);
  // A sent application only counts as done once the site has confirmed it.
  const state = view.applications.find(a => a.id === done?.item.id)?.state;
  // Anything else counts as done until the item comes back with news.
  const untouched = !current || (done !== null && current.at === done.item.at && current.ask === done.item.ask);
  const finished = done && done.item.id === selected && (done.did === 'submit' ? state === 'submitted' : untouched) ? done : null;
  useEffect(() => {
    if (finished || current) return;
    if (phone) { if (reading) history.back(); } else if (shown[0]) setSelected(shown[0].id);
  });
  const item = finished ? null : current;
  // Shown at once, and taken back if it turns out not to have worked.
  const act: Act = (what, worked, remembered = false) => {
    if (!item) return;
    const mine: Done = { item, did: what, remembered };
    setDone(mine);
    void worked.then(ok => { if (!ok) setDone(now => (now === mine ? null : now)); });
  };
  const undo = (): void => {
    if (!done) return;
    void (done.did === 'drop' ? api.undoDrop(done.item.id) : api.undoJob(done.item.id));
    setDone(null);
  };
  const choose = (id: string): void => {
    setSelected(id);
    setDone(null);
    if (phone && !reading) { history.pushState(null, ''); setReading(true); window.scrollTo(0, 0); }
  };
  const job = finished?.item.job ?? item?.job;
  const n = items.length;
  return (
    <main className={`inbox ${reading ? 'reading' : ''}`}>
      <section className="list" aria-label="Inbox list">
        <div style={{ padding: '0 8px' }}><h1>{n === 0 ? 'All caught up' : n === 1 ? '1 thing needs you' : `${n} things need you`}</h1><p className="muted" style={{ marginTop: 6 }}>Nothing is sent until you say so.</p></div>
        <div className="tabs" style={{ padding: '0 8px' }}>{FILTERS.map(([k, label]) => <button key={k} className="tab" aria-pressed={filter === k} onClick={() => { setFilter(k); if (phone) return; const first = items.find(i => k === 'all' || i.kind === k); if (first) choose(first.id); }}>{label}</button>)}</div>
        <div className="stack" style={{ gap: 4 }}>
          {shown.map(i => <button key={i.id} className="item" aria-current={i.id === selected} onClick={() => choose(i.id)}><span className="row spread" style={{ flexWrap: 'nowrap', width: '100%' }}><span className="strong">{i.job.title}</span><span className="small" style={{ whiteSpace: 'nowrap' }}>{ago(i.at)}</span></span><span className="meta">{i.job.company}</span><span className={`mark ${i.kind === 'job' ? 'new' : ''}`}>{i.ask}</span></button>)}
          {shown.length === 0 && <p className="muted" style={{ margin: '20px 8px' }}>Nothing here right now. New jobs and questions land in this list as they come up.</p>}
        </div>
      </section>
      <section className="detail" aria-label="Selected item">
        {phone && <button className="back" onClick={() => history.back()}><svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>Inbox</button>}
        {job && <header><div style={{ flex: '1 1 320px' }}><h2>{job.title}</h2><p className="muted" style={{ marginTop: 6 }}>{where(job)}</p></div><div style={{ textAlign: 'right' }}><div className="strong">{job.pay || 'Pay not listed'}</div><div className="meta" style={{ marginTop: 4 }}>Found on {job.site}</div></div></header>}
        {finished && <DonePanel done={finished} items={items} next={choose} undo={undo} go={go} />}
        {item?.kind === 'ready' && <Ready key={item.id} item={item} act={act} />}
        {item?.kind === 'question' && <Question key={item.id + questionsOf(item.app!)[0]?.key} item={item} act={act} />}
        {item?.kind === 'job' && <NewJob key={item.id} item={item} act={act} go={go} />}
        {item?.kind === 'help' && <Help key={item.id} item={item} act={act} />}
        {!job && <div className="body" style={{ paddingTop: 30 }}><p className="muted">When a job, a question or a finished form needs you, it opens here.</p><div><button className="plain" onClick={() => go('jobs')}>Find jobs</button></div></div>}
      </section>
    </main>
  );
}

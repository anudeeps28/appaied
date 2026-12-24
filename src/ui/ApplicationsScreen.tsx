import { useState } from 'react';
import type { Application, AppView } from '../shared/index.ts';
import { api } from './api.ts';
import { date, outcomeOf, OUTCOMES, type Outcome } from './format.ts';

const ORDER: Outcome[] = ['interview', 'submitted', 'no_reply', 'closed'];
const NEXT: Record<Outcome, string> = { interview: 'Get ready for it', submitted: 'Nothing to do', no_reply: 'Send a follow-up', closed: 'Nothing to do' };

function Detail({ app }: { app: Application }) {
  const [state, setState] = useState(app.state as 'submitted' | 'interview' | 'closed');
  const [next, setNext] = useState(app.nextStep);
  const shown = app.answers.filter(a => a.value);
  return (
    <section className="panel" aria-label={`Copy for ${app.job.company}`} style={{ marginTop: 18, padding: '20px 24px' }}>
      <h2>What happened with {app.job.company}?</h2>
      <form className="row" style={{ margin: '10px 0 22px', alignItems: 'flex-end' }} onSubmit={e => { e.preventDefault(); void api.setOutcome(app.id, state, next.trim()); }}>
        <div><label className="label" htmlFor="st">Status</label><select id="st" className="field" value={state} onChange={e => setState(e.target.value as typeof state)}><option value="submitted">Submitted</option><option value="interview">Interview</option><option value="closed">Closed</option></select></div>
        <div style={{ flex: '1 1 260px' }}><label className="label" htmlFor="nx">Next step</label><input id="nx" className="field" value={next} placeholder="Video call, Jan 6 at 10 am" onChange={e => setNext(e.target.value)} /></div>
        <button className="plain">Save</button>
      </form>
      <h2 style={{ marginBottom: 10 }}>What you sent to {app.job.company}</h2>
      {shown.length === 0 && <p className="muted">You sent this one yourself, so there is no copy of the answers.</p>}
      {shown.map(a => <p key={`${a.step}/${a.key}`} style={{ marginBottom: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><strong>{/[?:.]$/.test(a.label) ? a.label : `${a.label}:`}</strong> {a.agreement && a.type === 'checkbox' ? 'You agreed' : a.value}</p>)}
    </section>
  );
}

export function ApplicationsScreen({ view }: { view: AppView }) {
  const [tab, setTab] = useState<Outcome | 'all'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const all = view.applications.flatMap(app => { const outcome = outcomeOf(app); return outcome ? [{ app, outcome }] : []; })
    .sort((a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome) || (b.app.sentAt ?? 0) - (a.app.sentAt ?? 0));
  const rows = all.filter(r => (tab === 'all' || r.outcome === tab) && `${r.app.job.title} ${r.app.job.company}`.toLowerCase().includes(q.trim().toLowerCase()));
  const detail = rows.find(r => r.app.id === open);
  return (
    <main className="page">
      <div className="row spread" style={{ alignItems: 'flex-end', marginBottom: 20 }}><div><h1>Applications</h1><p className="muted" style={{ marginTop: 6 }}>Everything you've sent, with a copy of each answer.</p></div>
        <div style={{ flex: '0 1 280px' }}><label className="label" htmlFor="find">Find a job or company</label><input id="find" type="search" className="field" value={q} onChange={e => setQ(e.target.value)} /></div></div>
      <div role="group" aria-label="Filter by status" className="tabs" style={{ marginBottom: 14 }}>{(['all', ...ORDER] as const).map(k => <button key={k} className="tab" aria-pressed={tab === k} onClick={() => { setTab(k); setOpen(null); }}>{k === 'all' ? 'All' : OUTCOMES[k]} {k === 'all' ? all.length : all.filter(r => r.outcome === k).length}</button>)}</div>
      <div className="panel" style={{ overflowX: 'auto' }}>
        {rows.length > 0 ? <table><thead><tr><th scope="col" style={{ width: '32%' }}>Job</th><th scope="col">Status</th><th scope="col">Sent</th><th scope="col" style={{ width: '26%' }}>Next step</th><th scope="col">Copy</th></tr></thead><tbody>
          {rows.map(({ app, outcome }) => <tr key={app.id}><th scope="row"><span className="strong">{app.job.title}</span><span className="meta" style={{ display: 'block' }}>{app.job.company}</span></th><td><span className={`status ${outcome}`}>{OUTCOMES[outcome]}</span></td><td>{app.sentAt ? date(app.sentAt) : ''}</td><td>{app.nextStep || NEXT[outcome]}</td>
            <td><button className="link" aria-expanded={open === app.id} onClick={() => setOpen(open === app.id ? null : app.id)}>{open === app.id ? 'Hide' : 'See answers'}</button></td></tr>)}
        </tbody></table> : <p className="muted" style={{ padding: '28px 16px' }}>{all.length ? 'No applications match. Try another word or status.' : "Nothing sent yet. Applications land here once you've submitted them."}</p>}
      </div>
      {detail && <Detail key={detail.app.id} app={detail.app} />}
    </main>
  );
}

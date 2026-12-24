import { useState } from 'react';
import type { AppView, Settings } from '../shared/index.ts';
import { api } from './api.ts';
import { clock, day, plural, when, where } from './format.ts';
import type { Screen } from './main.tsx';

const isLink = (text: string): boolean => /^https?:\/\/\S+$/i.test(text.trim());

function Watch({ view }: { view: AppView }) {
  const { settings, jobs } = view;
  const [want, setWant] = useState(settings.want);
  const save = (): void => { if (want.trim() && want !== settings.want) void api.changeSettings({ want: want.trim() }); };
  const names = [settings.sites.indeed && 'Indeed', settings.sites.linkedin && 'LinkedIn', settings.sites.greenhouse && 'Greenhouse'].filter(Boolean).join(', ');
  const title = jobs.checking ? 'Checking your sites…' : settings.checksOn ? "I'm looking for jobs for you" : 'Automatic checks are paused';
  const last = jobs.lastCheckAt === null ? '' : `Last check at ${clock(jobs.lastCheckAt)} found ${jobs.lastCheckFound === 0 ? 'nothing new for your inbox' : plural(jobs.lastCheckFound, 'good one')}. `;
  const text = jobs.checking ? `${names}. This can take a minute.` : settings.checksOn ? `${last}${jobs.nextCheckAt ? `Next check ${when(jobs.nextCheckAt)}.` : ''}` : 'Nothing new will arrive until you turn them back on.';
  return (
    <section className="panel" aria-label="Automatic checks" style={{ padding: '18px 20px', marginBottom: 26 }}>
      <div className="row spread" style={{ gap: '12px 20px' }}>
        <div style={{ flex: '1 1 300px' }}><div role="status"><h2>{title}</h2></div><p className="muted" style={{ marginTop: 3 }}>{text}</p></div>
        <div className="row" style={{ gap: 8 }}><label htmlFor="every" style={{ fontWeight: 600 }}>Check</label>
          <select id="every" className="field" style={{ width: 'auto', minHeight: 44 }} value={settings.everyHours} onChange={e => void api.changeSettings({ everyHours: Number(e.target.value) as Settings['everyHours'] })}><option value={1}>Every hour</option><option value={2}>Every 2 hours</option><option value={24}>Once a day</option></select>
          <button className="plain" disabled={jobs.checking || jobs.searching} onClick={() => { save(); void api.checkNow(); }}>{jobs.checking ? 'Checking…' : 'Check now'}</button>
          <button className="plain" onClick={() => void api.changeSettings({ checksOn: !settings.checksOn })}>{settings.checksOn ? 'Pause' : 'Turn on'}</button></div>
      </div>
      <div style={{ marginTop: 16 }}><label className="label" htmlFor="want">What I look for</label><input id="want" className="field" value={want} onChange={e => setWant(e.target.value)} onBlur={save} /></div>
      <p className="meta" style={{ marginTop: 10 }}>The best matches go to your inbox under New jobs. The rest wait here. Checks run while your computer is on and AppAIed is open.</p>
    </section>
  );
}

export function JobsScreen({ view, go }: { view: AppView; go: (s: Screen) => void }) {
  const { jobs, settings } = view;
  const [tab, setTab] = useState<'auto' | 'manual'>('auto');
  const [q, setQ] = useState(jobs.lastQuery);
  const [on, setOn] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const auto = tab === 'auto';
  const list = jobs.jobs.filter(j => j.origin === tab && (j.status === 'found' || j.status === 'inbox'));
  const picked = on.filter(id => list.some(j => j.id === id));
  const kept = jobs.lastQuery !== '' && settings.want.includes(jobs.lastQuery);
  const search = async (): Promise<void> => {
    if (!q.trim()) return;
    if (!isLink(q)) { setOn([]); await api.search(q.trim()); return; }
    await api.applyToLink(q.trim());
    setQ('');
    setNote('Added to the queue. It comes back to your inbox before it is sent.');
  };
  const apply = async (): Promise<void> => {
    await api.applyTo(picked);
    setNote(`${picked.length} added to the queue. Each one comes back to your inbox before it is sent.`);
    setOn([]);
  };
  return (
    <main className="page">
      <h1>Find jobs</h1>
      <div role="group" aria-label="How to find jobs" className="tabs big" style={{ margin: '16px 0 20px' }}>{([['auto', 'Found for you'], ['manual', 'Search yourself']] as const).map(([k, label]) => <button key={k} className="tab" aria-pressed={tab === k} onClick={() => { setTab(k); setOn([]); setNote(''); }}>{label}</button>)}</div>
      {auto ? <Watch key={settings.want} view={view} /> : (
        <form className="row" style={{ gap: 12, alignItems: 'flex-end', marginBottom: 26 }} onSubmit={e => { e.preventDefault(); void search(); }}>
          <div style={{ flex: '1 1 420px' }}><label className="label" htmlFor="q">Look for something specific, just this once</label><input id="q" className="field" style={{ minHeight: 50, fontSize: 16 }} value={q} placeholder="Hospital data jobs in Chicago, or a link to a job" onChange={e => setQ(e.target.value)} /></div>
          <button className="primary" style={{ minHeight: 50 }} disabled={jobs.searching || jobs.checking}>{jobs.searching ? 'Searching…' : isLink(q) ? 'Fill in this one' : 'Search'}</button>
        </form>
      )}
      {jobs.error && <p className="notice" role="alert" style={{ marginBottom: 14 }}>{jobs.error}</p>}
      {jobs.notices.map(n => <div key={n.site} className="notice" style={{ marginBottom: 14 }}><span>{n.text}</span>{n.action === 'sign_in' && <button className="plain" onClick={() => void api.signInTo('linkedin')}>Sign in to LinkedIn</button>}{n.action === 'connect' && <button className="plain" onClick={() => void api.openHelp('connect_indeed')}>Connect Indeed</button>}</div>)}
      {!auto && !jobs.searched && list.length === 0 && <p className="muted" style={{ maxWidth: '60ch' }} role="status">{jobs.searching ? 'Looking on your sites. This can take a minute.' : note || 'Type a role, place or company, then search. I list what I find here. You can also paste a link to a job, and I fill in its form.'}</p>}
      {(auto || jobs.searched || list.length > 0) && <>
        <div className="row spread" style={{ marginBottom: 10 }}><div role="status"><h2>{auto ? `${plural(list.length, 'job')} found for you` : plural(list.length, 'result')}</h2></div>
          <div className="row" style={{ gap: 8 }}>{!auto && <button className="plain" disabled={kept} onClick={() => void api.changeSettings({ want: `${settings.want}. Also: ${jobs.lastQuery}` })}>{kept ? 'Added to automatic checks' : 'Keep looking for this'}</button>}
            {list.length > 0 && <button className="plain" onClick={() => setOn(picked.length === list.length ? [] : list.map(j => j.id))}>{picked.length === list.length ? 'Clear all' : 'Pick all'}</button>}</div></div>
        {list.length === 0
          ? <p className="muted">{jobs.checking || jobs.searching ? 'Looking now…' : auto ? 'Nothing yet. The next check may bring some, or try describing the job differently.' : 'I found nothing that fits. Try other words or a wider place.'}</p>
          : <div className="panel" style={{ overflow: 'hidden' }}>{list.map(j => (
            <div key={j.id} className={`job ${on.includes(j.id) ? 'on' : ''}`}>
              <label><input type="checkbox" checked={on.includes(j.id)} onChange={() => { setNote(''); setOn(on.includes(j.id) ? on.filter(x => x !== j.id) : [...on, j.id]); }} /><span><span className="strong" style={{ display: 'block', fontSize: 16 }}>{j.title}</span><span className="muted">{where(j)}</span></span></label>
              <span>{j.why}{j.status === 'inbox' && <button className="link" style={{ display: 'block', fontSize: 14, textDecoration: 'none' }} onClick={() => go('inbox')}>Also in your inbox</button>}</span>
              <span style={{ textAlign: 'right' }}>{j.pay || 'Pay not listed'}<span className="small" style={{ display: 'block' }}>{j.site}, {day(j.postedAt ?? j.foundAt)}</span></span>
            </div>))}</div>}
        {list.length > 0 && <div className="bar"><button className="primary" disabled={picked.length === 0} onClick={() => void apply()}>{picked.length === 0 ? 'Pick a job first' : `Fill in ${plural(picked.length, 'application')}`}</button><span className="muted grow" role="status">{note || 'I fill in the forms. You check each one before it goes out.'}</span></div>}
      </>}
    </main>
  );
}

import { useState } from 'react';
import type { AppView } from '../shared/index.ts';
import { api, did, onPhone } from './api.ts';
import { clock, day, hours, plural, when, where } from './format.ts';
import type { Screen } from './App.tsx';

const isLink = (text: string): boolean => /^https?:\/\/\S+$/i.test(text.trim());

function Watch({ view }: { view: AppView }) {
  const { settings, jobs } = view;
  const [want, setWant] = useState(settings.want);
  const save = (): void => { if (want.trim() && want !== settings.want) void api.changeSettings({ want: want.trim() }); };
  const names = [settings.sites.indeed && 'Indeed', settings.sites.linkedin && 'LinkedIn', settings.sites.greenhouse && 'Greenhouse'].filter(Boolean).join(', ');
  const title = jobs.checking ? 'Checking your sites…' : settings.checksOn ? "I'm looking for jobs for you" : 'Automatic checks are paused';
  const last = jobs.lastCheckAt === null ? '' : `Last check at ${clock(jobs.lastCheckAt)} found ${jobs.lastCheckFound === 0 ? 'nothing new for your inbox' : plural(jobs.lastCheckFound, 'good one')}. `;
  const text = jobs.checking ? `${names}. I read every job in full, so this takes a few minutes. You can keep working.` : settings.checksOn ? `${last}${jobs.nextCheckAt ? `Next check ${when(jobs.nextCheckAt)}.` : ''}` : 'Nothing new will arrive until you turn them back on.';
  return (
    <section className="panel" aria-label="Automatic checks" style={{ padding: '18px 20px', marginBottom: 26 }}>
      <div className="row spread" style={{ gap: '12px 20px' }}>
        <div style={{ flex: '1 1 300px' }}><div role="status"><h2>{title}</h2></div><p className="muted" style={{ marginTop: 3 }}>{text}</p></div>
        <div className="row" style={{ gap: 8 }}><button className="plain" disabled={jobs.checking || jobs.searching} onClick={() => { save(); void api.checkNow(); }}>{jobs.checking ? 'Checking…' : 'Check now'}</button>
          <button className="plain" onClick={() => void api.changeSettings({ checksOn: !settings.checksOn })}>{settings.checksOn ? 'Pause' : 'Turn on'}</button></div>
      </div>
      <div style={{ marginTop: 16 }}><label className="label" htmlFor="want">What I look for</label><input id="want" className="field" value={want} onChange={e => setWant(e.target.value)} onBlur={save} /></div>
      <p className="meta" style={{ marginTop: 10 }}>I check every day at {hours(jobs.checkHours)}, in the background, and read each new job in full. The ones that fit your resume best go to your inbox. The rest wait here. Your computer has to be on and AppAIed open; if I miss a time, I catch up.</p>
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
    if (!await did('applyToLink', q.trim())) return;
    setQ('');
    setNote('Added to the queue. It comes back to your inbox before it is sent.');
  };
  const apply = async (): Promise<void> => {
    if (!await did('applyTo', picked)) return;
    setNote(`${picked.length} added to the queue. Each one comes back to your inbox before it is sent.`);
    setOn([]);
  };
  return (
    <main className="page">
      <h1>Find jobs</h1>
      <div role="group" aria-label="How to find jobs" className="tabs big" style={{ margin: '16px 0 20px' }}>{([['auto', 'Found for you'], ['manual', 'Search yourself']] as const).map(([k, label]) => <button key={k} className="tab" aria-pressed={tab === k} onClick={() => { setTab(k); setOn([]); setNote(''); }}>{label}</button>)}</div>
      {view.applications.length === 0 && <ol className="found how" aria-label="What happens next">
        <li><b>I look for jobs.</b> The best ones go to your Inbox.</li><li><b>You say yes to a job.</b> I fill in its form.</li><li><b>You check it and press Submit.</b> Nothing is sent before that.</li></ol>}
      {auto ? <Watch key={settings.want} view={view} /> : (
        <form className="row" style={{ gap: 12, alignItems: 'flex-end', marginBottom: 26 }} onSubmit={e => { e.preventDefault(); void search(); }}>
          <div style={{ flex: '1 1 420px' }}><label className="label" htmlFor="q">Look for something specific, just this once</label><input id="q" className="field" style={{ minHeight: 50, fontSize: 16 }} value={q} placeholder="Hospital data jobs in Chicago, or a link to a job" onChange={e => setQ(e.target.value)} /></div>
          <button className="primary" style={{ minHeight: 50 }} disabled={jobs.searching || jobs.checking}>{jobs.searching ? 'Searching…' : isLink(q) ? 'Fill in this one' : 'Search'}</button>
        </form>
      )}
      {jobs.error && <p className="notice" role="alert" style={{ marginBottom: 14 }}>{jobs.error}</p>}
      {jobs.notices.map(n => <div key={n.site} className="notice" style={{ marginBottom: 14 }}><span>{n.text}</span>{n.open && !onPhone() && <button className="plain" onClick={() => void api.openSite(n.open!)}>Open {n.site}</button>}</div>)}
      {!auto && !jobs.searched && list.length === 0 && <p className="muted" style={{ maxWidth: '60ch' }} role="status">{jobs.searching ? 'Looking on your sites and reading each job. This takes a few minutes.' : note || 'Type a role, place or company, then search. I list what I find here. You can also paste a link to a job, and I fill in its form.'}</p>}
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

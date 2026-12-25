import { useEffect, useState } from 'react';
import type { AppView, ResumeFacts, SavedAnswer } from '../shared/index.ts';
import { api } from './api.ts';

const SLOW_S = 30;

function Reading({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const seconds = Math.max(0, Math.round((now - startedAt) / 1000));
  const slow = seconds >= SLOW_S;
  return (
    <>
      <progress aria-label="Reading your resume" style={{ width: '100%', accentColor: '#0B6B57' }} />
      <p role="status">{slow ? 'This is taking longer than usual. You can keep waiting, or type the basics yourself.' : 'Claude is reading it to find your contact details, jobs and skills. This usually takes under a minute.'}</p>
      <div className="row"><span className="meta">{seconds} seconds so far</span>{slow && <button className="plain" onClick={() => void api.fillInMyself()}>Fill it in myself</button>}</div>
    </>
  );
}

function Basic({ answer }: { answer: SavedAnswer }) {
  const [value, setValue] = useState(answer.value);
  return (
    <div style={{ flex: '1 1 240px' }}><label className="label" htmlFor={answer.id}>{answer.question}</label>
      <input id={answer.id} className="field" value={value} onChange={e => setValue(e.target.value)} onBlur={() => { if (value !== answer.value) void api.changeAnswer(answer.id, { value }); }} /></div>
  );
}

function List({ title, name, items, add }: { title: string; name: 'jobs' | 'schools' | 'skills'; items: string[]; add: string }) {
  const [text, setText] = useState('');
  const save = (next: string[]): void => void api.changeFacts({ [name]: next } as Partial<ResumeFacts>);
  const put = (): void => { if (text.trim() && !items.includes(text.trim())) save([...items, text.trim()]); setText(''); };
  return (
    <section><h2>{title}</h2>
      {items.length > 0 ? <ul className="chips" aria-label={title}>{items.map(i => <li key={i}>{i}<button aria-label={`Remove ${i}`} onClick={() => save(items.filter(x => x !== i))}>×</button></li>)}</ul> : <p className="muted">None found.</p>}
      <form className="row" style={{ marginTop: 10 }} onSubmit={e => { e.preventDefault(); put(); }}><input className="field" style={{ flex: '1 1 200px', width: 'auto' }} aria-label={add} placeholder={add} value={text} onChange={e => setText(e.target.value)} /><button className="plain" disabled={!text.trim()}>Add</button></form>
    </section>
  );
}

function Found({ view, facts }: { view: AppView; facts: ResumeFacts }) {
  const basics = view.savedAnswers.filter(a => a.group === 'basics');
  return (
    <>
      <p className="found" role="status"><b>{facts.jobs.length + facts.skills.length > 0 ? "Here's what I found." : 'Type in the basics below.'}</b> Fix anything that's wrong. I use this to fill in your forms.</p>
      <section><h2>About you</h2><div className="row" style={{ gap: 14, marginTop: 10, alignItems: 'flex-start' }}>{basics.map(a => <Basic key={a.id + a.value} answer={a} />)}</div></section>
      <List title="Your jobs" name="jobs" items={facts.jobs} add="Add a job" />
      <List title="Your education" name="schools" items={facts.schools} add="Add a degree or course" />
      <List title="Your skills" name="skills" items={facts.skills} add="Add a skill" />
    </>
  );
}

export function ResumeStep({ view }: { view: AppView }) {
  const { resume, reading } = view;
  const busy = reading.startedAt !== null;
  const facts = busy || reading.error ? null : resume?.facts;
  return (
    <>
      <div className="drop" style={facts ? { padding: '18px 22px' } : undefined}>
        <div style={{ fontSize: 18, fontWeight: 650, overflowWrap: 'anywhere' }}>{resume?.name ?? 'Choose your resume'}</div>
        {!resume && !reading.error && <div className="muted">A PDF or Word file. It stays on this computer, and Claude reads it.</div>}
        {busy && <Reading key={reading.startedAt} startedAt={reading.startedAt!} />}
        {reading.error && <p className="notice" role="alert">{reading.error}</p>}
        {resume && !busy && !reading.error && !facts && <p className="muted">I haven't shown you what I found in it yet.</p>}
        {!busy && <div className="row">
          {resume && !facts && <button className="primary" onClick={() => void api.rereadResume()}>{reading.error ? 'Try again' : 'Read it now'}</button>}
          <button className={resume ? 'plain' : 'primary'} onClick={() => void api.chooseResume()}>{resume ? 'Use a different file' : 'Choose a file'}</button>
          {resume && !facts && <button className="plain" onClick={() => void api.fillInMyself()}>Fill it in myself</button>}
        </div>}
      </div>
      {facts && <Found view={view} facts={facts} />}
    </>
  );
}

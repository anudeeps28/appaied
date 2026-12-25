import { useRef, useState } from 'react';
import type { Answer, Application } from '../shared/index.ts';
import { api, onPhone } from './api.ts';
import { SOURCES } from './format.ts';

export const keyOf = (a: Answer): string => `${a.step}/${a.key}`;
const isResume = (a: Answer): boolean => a.type === 'file' && a.source !== 'ai_written' && a.source !== 'user';
const sourceOf = (a: Answer): string => (a.open ? 'This needs your answer' : a.type === 'checkbox' && !a.value ? 'Left unticked' : a.sure || a.source === 'ai_written' ? SOURCES[a.source] : `${SOURCES[a.source]}, please check`);

/** What a field shows. It follows changes made on the other device, but not late echoes of the person's own typing. */
function useShown(value: string): [string, (next: string) => void] {
  const [shown, setShown] = useState(value);
  const [last, setLast] = useState(value);
  const typed = useRef<string[]>([]);
  if (value !== last) {
    setLast(value);
    const tidied = /^[\d.]+$/.test(value) && typed.current.some(t => t.replace(/[^\d.]/g, '') === value); // "90,000" is kept as 90000.
    if (value === shown) typed.current = [];
    else if (!tidied && !typed.current.includes(value)) { typed.current = []; setShown(value); }
  }
  return [shown, next => { typed.current = [...typed.current, next]; setShown(next); }];
}

function Input({ app, answer, disabled }: { app: Application; answer: Answer; disabled: boolean }) {
  const [value, setValue] = useShown(answer.value);
  const id = `f-${keyOf(answer)}`;
  const save = (next: string): void => { setValue(next); void api.edit(app.id, keyOf(answer), next); };
  const mark = !answer.sure || answer.open ? 'needs' : '';
  const cls = `field ${mark}`;
  if (answer.type === 'checkbox') return <label className={`check ${mark}`}><input id={id} type="checkbox" disabled={disabled} checked={value === 'Yes'} onChange={e => save(e.target.checked ? 'Yes' : '')} />Tick this box</label>;
  if (answer.type === 'checkboxes') {
    const on = value.split('\n').filter(Boolean);
    return <div role="group" className={mark} aria-label={answer.label}>{answer.options.map(o => <label key={o} className="check"><input type="checkbox" disabled={disabled} checked={on.includes(o)} onChange={e => save((e.target.checked ? [...on, o] : on.filter(x => x !== o)).join('\n'))} />{o}</label>)}</div>;
  }
  if (answer.options.length > 0) return <select id={id} className={cls} disabled={disabled} value={value} onChange={e => save(e.target.value)}><option value="">No answer</option>{answer.options.map(o => <option key={o}>{o}</option>)}</select>;
  if (answer.type === 'textarea' || answer.type === 'file' || value.length > 60) return <textarea id={id} className={cls} disabled={disabled} rows={answer.type === 'file' ? 9 : 3} value={value} onChange={e => save(e.target.value)} />;
  return <input id={id} className={cls} disabled={disabled} type={answer.type === 'date' ? 'date' : 'text'} value={value} onChange={e => save(e.target.value)} />;
}

function Agreement({ app, answer, disabled }: { app: Application; answer: Answer; disabled: boolean }) {
  const [value, setValue] = useShown(answer.value);
  return (
    <div className="question" style={{ padding: '16px 18px', gap: 10 }}>
      <div className="strong">{answer.label}</div>
      {answer.text && answer.text !== answer.label && <div className="legal" tabIndex={0}>{answer.text}</div>}
      {answer.type === 'checkbox'
        ? <label className="check"><input type="checkbox" disabled={disabled} checked={value === 'Yes'} onChange={e => { const next = e.target.checked ? 'Yes' : ''; setValue(next); void api.edit(app.id, keyOf(answer), next); }} />I've read this and agree{answer.required ? '' : ' (optional)'}</label>
        : <Input app={app} answer={answer} disabled={disabled} />}
    </div>
  );
}

/** Every answer on the form, where each came from, and the agreements only the person can accept. */
export function Review({ app, disabled }: { app: Application; disabled: boolean }) {
  const agreements = app.answers.filter(a => a.agreement);
  const rows = app.answers.filter(a => !a.agreement && !isResume(a));
  const otherFiles = app.answers.filter(a => isResume(a) && !(a.value && /resume/i.test(a.label)));
  const letter = app.answers.find(a => a.type === 'file' && !isResume(a) && a.value);
  return (
    <>
      {rows.length > 0 && <div className="answers">{rows.map(a => (
        <div className="answer" key={keyOf(a)}><label htmlFor={`f-${keyOf(a)}`}>{a.label}</label><Input app={app} answer={a} disabled={disabled} /><span className="small">{sourceOf(a)}</span></div>
      ))}
        <div className="answer"><span className="name">Files</span><span className="row" style={{ gap: '4px 18px', gridColumn: 'span 2' }}>
          {app.resumeName && (onPhone() ? <span>{app.resumeName}</span> : <button className="link" onClick={() => void api.openResume()}>{app.resumeName}</button>)}{letter && !onPhone() && <button className="link" onClick={() => void api.openLetter(app.id)}>Cover letter (PDF)</button>}{otherFiles.map(a => <span key={keyOf(a)}>{a.label}: {a.value || 'nothing attached'}</span>)}</span></div>
      </div>}
      {agreements.length > 0 && <section className="stack" style={{ gap: 12 }}><div><h3>Only you can agree to these</h3><p className="meta">I never tick these for you, and I don't save them for next time.</p></div>{agreements.map(a => <Agreement key={keyOf(a)} app={app} answer={a} disabled={disabled} />)}</section>}
    </>
  );
}

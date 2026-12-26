import { useState } from 'react';
import type { AppView, SavedAnswer } from '../shared/index.ts';
import { api, onPhone } from './api.ts';
import { date } from './format.ts';

const GROUPS: [SavedAnswer['group'], string, string][] = [
  ['basics', 'The basics', 'Taken from your resume.'],
  ['work', 'Work details', 'Saved from questions you answered.'],
  ['personal', 'Personal questions', 'I never guess these. They are optional on most forms.'],
];

function Row({ answer }: { answer: SavedAnswer }) {
  const [value, setValue] = useState(answer.value);
  const save = (): void => { if (value !== answer.value) void api.changeAnswer(answer.id, { value }); };
  return (
    <div className="saved"><label htmlFor={answer.id}>{answer.question}</label>
      <input id={answer.id} className={`field ${answer.alwaysAsk ? 'needs' : ''}`} disabled={answer.alwaysAsk} value={answer.alwaysAsk ? 'Asks you each time' : value} placeholder="Not answered yet, so I'll ask" onChange={e => setValue(e.target.value)} onBlur={save} />
      <label className="row" style={{ gap: 8, fontSize: 14 }}><input type="checkbox" checked={answer.alwaysAsk} onChange={e => void api.changeAnswer(answer.id, { alwaysAsk: e.target.checked })} />Always ask me</label></div>
  );
}

export function AnswersScreen({ view }: { view: AppView }) {
  const { resume, settings, savedAnswers } = view;
  const [style, setStyle] = useState<string | null>(null);
  const { reading } = view;
  const busy = reading.startedAt !== null;
  return (
    <main className="page">
      <h1>My answers</h1><p className="muted" style={{ margin: '6px 0 26px', maxWidth: '64ch' }}>I use these to fill in forms. If a form asks something that isn't here, I ask you.</p>
      <div className="split" style={{ gap: '32px 40px' }}>
        <div className="stack" style={{ flex: '3 1 520px', minWidth: 0, gap: 30 }}>{GROUPS.map(([id, name, note]) => <section key={id}><h2>{name}</h2><p className="meta" style={{ margin: '4px 0 10px' }}>{note}</p>{savedAnswers.filter(a => a.group === id).map(a => <Row key={a.id + a.value} answer={a} />)}</section>)}</div>
        <aside className="stack" style={{ flex: '1 1 260px', gap: 14 }}><h2>{onPhone() ? 'Cover letters' : 'Files'}</h2>
          {!onPhone() && <div className="panel" style={{ padding: '16px 18px' }}><button className="link" style={{ overflowWrap: 'anywhere' }} onClick={() => void api.openResume()}>{resume?.name}</button><div className="meta" role="status" style={{ margin: '2px 0 12px' }}>{busy ? 'Reading it…' : resume && `Main resume, added ${date(resume.addedAt)}`}</div><button className="plain" disabled={busy} onClick={() => void api.chooseResume()}>Replace</button>{reading.error && <div className="notice" role="alert" style={{ marginTop: 12 }}><span>{reading.error}</span><button className="plain" onClick={() => void api.rereadResume()}>Try again</button></div>}</div>}
          <div className="panel" style={{ padding: '16px 18px' }}><label className="strong" htmlFor="style">Cover letter style</label>
            {style === null ? <><div className="meta" style={{ margin: '2px 0 12px', whiteSpace: 'pre-wrap' }}>{settings.coverLetterStyle}</div><button className="plain" onClick={() => setStyle(settings.coverLetterStyle)}>Edit style</button></>
              : <><p className="meta" style={{ margin: '2px 0 8px' }}>Describe it, or paste a letter you like.</p><textarea id="style" className="field" rows={7} value={style} onChange={e => setStyle(e.target.value)} /><div className="row" style={{ marginTop: 10 }}><button className="plain" onClick={() => { void api.changeSettings({ coverLetterStyle: style }); setStyle(null); }}>Save</button><button className="plain" onClick={() => setStyle(null)}>Cancel</button></div></>}</div>
          <p className="meta">Your files and answers are kept on {onPhone() ? 'your' : 'this'} computer. The AI you connect reads them to fill in forms.</p></aside>
      </div>
    </main>
  );
}

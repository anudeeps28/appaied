import { useEffect, useRef, useState } from 'react';
import type { AppView } from '../shared/index.ts';
import { AiNotice } from './AiStep.tsx';
import { AnswersScreen } from './AnswersScreen.tsx';
import { api, onPhone, onProblem } from './api.ts';
import { ApplicationsScreen } from './ApplicationsScreen.tsx';
import { ApplyingScreen } from './ApplyingScreen.tsx';
import { Brand } from './Brand.tsx';
import { inboxItems } from './format.ts';
import { InboxScreen } from './InboxScreen.tsx';
import { JobsScreen } from './JobsScreen.tsx';
import { PhoneScreen } from './PhoneScreen.tsx';
import { SetupScreen } from './SetupScreen.tsx';

export type Screen = 'inbox' | 'jobs' | 'applying' | 'applications' | 'answers' | 'phone' | 'setup';
const NAV: [Exclude<Screen, 'setup'>, string, string][] = [
  ['inbox', 'Inbox', 'M4 13l2.5-8h11L20 13v6H4zM4 13h5l1.2 2.5h3.6L15 13h5'],
  ['jobs', 'Find jobs', 'M17.5 11a6.5 6.5 0 11-13 0 6.500 6.500 0 0113 0zM16 16l4.500 4.500'],
  ['applying', 'Applying now', 'M5 4.500h14a2 2 0 012 2v11a2 2 0 01-2 2H5a2 2 0 01-2-2v-11a2 2 0 012-2zM3 9h18M8 14h5'],
  ['applications', 'Applications', 'M4 6.500l1.500 1.500L8 5M4 13l1.500 1.500L8 11.500M4 19.500l1.500 1.500L8 18M12 6.500h8M12 13h8M12 19.500h8'],
  ['answers', 'My answers', 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3'],
  ['phone', 'My phone', 'M8 3h8a1.500 1.500 0 011.500 1.500v15A1.500 1.500 0 0116 21H8a1.500 1.500 0 01-1.500-1.500v-15A1.500 1.500 0 018 3zM11 18h2'],
];
const SHORT: Partial<Record<Screen, string>> = { jobs: 'Jobs', applying: 'Now', applications: 'Sent', answers: 'Answers' };
const AI_LINE = { ready: 'Claude Code connected', sign_in: 'Claude Code signed out', missing: 'Claude Code not found', signing_in: 'Waiting for your sign-in', installing: 'Installing Claude Code', outdated: 'Claude Code needs an update', broken: 'Claude Code isn’t starting', limit: 'Claude plan limit reached', checking: 'Looking for Claude Code' };

function Report({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('Loading…');
  useEffect(() => { ref.current?.showModal(); void api.report().then(t => setText(t ?? '')); }, []);
  return (
    <dialog ref={ref} onClose={close} aria-labelledby="report-title">
      <h2 id="report-title">Report a problem</h2>
      <p className="muted" style={{ margin: '6px 0 14px' }}>This is everything in the report: sites, steps, form labels and errors. Your answers and files are not in it. Save it, then send it to whoever gave you AppAIed.</p>
      <pre tabIndex={0}>{text}</pre>
      <div className="row" style={{ marginTop: 16 }}><button className="primary" onClick={() => void api.saveReport()}>Save the report</button><button className="plain" onClick={() => ref.current?.close()}>Close</button></div>
    </dialog>
  );
}

function Rail({ view, screen, go, report }: { view: AppView; screen: Screen; go: (s: Screen) => void; report: () => void }) {
  const count = inboxItems(view).length;
  const phone = onPhone();
  return (
    <nav className="rail" aria-label="Main">
      {!phone && <Brand />}
      {NAV.filter(([id]) => id !== 'phone' || view.phones.possible).map(([id, label, path]) => (
        <button key={id} className="nav" aria-current={screen === id ? 'page' : undefined} onClick={() => go(id)}>
          <svg aria-hidden width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
          <span className="grow">{(phone && SHORT[id]) || label}</span>{id === 'inbox' && count > 0 && <span className="count">{count}</span>}
        </button>
      ))}
      {!phone && <div className="rail-foot">
        <strong>{AI_LINE[view.ai.state]}</strong><span>{view.ai.detail}</span>
        <button className="link" onClick={() => go('setup')}>Change setup</button>
        <button className="link" onClick={report}>Report a problem</button>
      </div>}
    </nav>
  );
}

export function App() {
  const [view, setView] = useState<AppView | null>(null);
  const [screen, setScreen] = useState<Screen>('inbox');
  const [problem, setProblem] = useState('');
  const [reporting, setReporting] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    onProblem(setProblem);
    api.onView(setView);
    api.onInbox(() => setScreen('inbox'));
    void api.view().then(v => { if (v) setView(v); });
    const update = (): void => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
  }, []);
  useEffect(() => { setProblem(''); if (onPhone()) window.scrollTo(0, 0); }, [screen]); // Every screen shares one scroll there.
  if (!view) return <main className="page" role="status">Opening AppAIed…</main>;
  const toast = problem && <div className="notice toast" role="alert"><span className="grow">{problem}</span><button className="link" onClick={() => setProblem('')}>Close</button></div>;
  const update = view.update && <div className="notice" role="status" style={{ borderRadius: 0, borderWidth: '0 0 1px' }}><span>Version {view.update} is ready. It installs when you restart AppAIed.</span><button className="plain" onClick={() => void api.restartToUpdate()}>Restart now</button></div>;
  if (onPhone() && !view.settings.setupDone) return <main className="page"><h1>Almost there</h1><p className="muted" style={{ marginTop: 8 }}>Finish the setup in AppAIed on your computer. Then your jobs show up here.</p></main>;
  if (!view.settings.setupDone || screen === 'setup') return <>{update}<SetupScreen view={view} done={() => setScreen('jobs')} />{toast}</>;
  return (
    <div className="app">
      <Rail view={view} screen={screen} go={setScreen} report={() => setReporting(true)} />
      <div className="grow" style={{ minWidth: 0 }}>
        {!online && !onPhone() && <div className="notice" role="status" style={{ borderRadius: 0 }}>You're offline. Your answers are saved, and I'll carry on when you're back.</div>}
        {update}
        <AiNotice view={view} />
        {screen === 'inbox' && <InboxScreen view={view} go={setScreen} />}
        {screen === 'jobs' && <JobsScreen view={view} go={setScreen} />}
        {screen === 'applying' && <ApplyingScreen view={view} go={setScreen} />}
        {screen === 'applications' && <ApplicationsScreen view={view} />}
        {screen === 'answers' && <AnswersScreen view={view} />}
        {screen === 'phone' && <PhoneScreen view={view} />}
      </div>
      {toast}
      {reporting && <Report close={() => setReporting(false)} />}
    </div>
  );
}

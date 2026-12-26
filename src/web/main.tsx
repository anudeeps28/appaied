import { Component, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, Brand } from '../ui/index.ts';
import './phone.css';
import { createDemo } from './demo.ts';
import { askToNotify, canNotify, mayNotify } from './device.ts';
import { createRemote, type Remote } from './remote.ts';
import { forgetAll, forgetView, keepKnown, known, type Known } from './store.ts';
import { STORE } from './store-app.ts';
import { Welcome } from './Welcome.tsx';

const SAYS = { connecting: 'Connecting…', here: 'Computer connected', away: 'Computer is offline', gone: '' };
const LATER = 'appaied.later';

function AskToNotify({ remote, pushKey }: { remote: Remote; pushKey: string }) {
  const [hidden, setHidden] = useState(localStorage.getItem(LATER) === 'yes');
  const [problem, setProblem] = useState('');
  const renewed = useRef(false);
  const [may, setMay] = useState<boolean | null>(null);
  useEffect(() => { void mayNotify().then(setMay); }, []);
  const off = canNotify() && remote.status() === 'here' && !remote.notifies();
  useEffect(() => {
    // The person said yes before, but the address ran out. That is ours to repair, not theirs.
    if (!off || renewed.current || !may) return;
    renewed.current = true;
    void askToNotify(pushKey).then(target => target && remote.allowPush(target)).catch(() => undefined); // The card is still there.
  }, [off, may]);
  if (hidden || !canNotify() || remote.status() !== 'here' || may === null || (remote.notifies() && may)) return null;
  const allow = async (): Promise<void> => {
    try {
      const target = await askToNotify(pushKey);
      if (!target) setProblem('Notifications are off for AppAIed. You can turn them on in your phone’s settings.');
      else if (!await remote.allowPush(target)) setProblem('That didn’t reach your computer. Try again.');
      else setMay(true);
    } catch { setProblem('That didn’t work on this phone. Try again later.'); }
  };
  return (
    <section className="ask" aria-label="Notifications">
      <div><b>Want to know when something needs you?</b><p className="meta" role="status">{problem || 'I only send one when there are good jobs, or a form is waiting for you.'}</p></div>
      <div className="row"><button className="primary" onClick={() => void allow()}>Turn on notifications</button><button className="link" onClick={() => { localStorage.setItem(LATER, 'yes'); setHidden(true); }}>Not now</button></div>
    </section>
  );
}

const TOO_OLD = {
  computer: 'AppAIed on your computer is too old for this phone. Open it there and update it.',
  phone: STORE ? 'Your computer has a newer AppAIed. Update the app on this phone.' : 'Your computer has a newer AppAIed. Close this page and open it again.',
};

/** Without this, one screen that can't be drawn leaves an empty page, and the kept copy would do it again next time. */
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError(): { broken: boolean } { return { broken: true }; }
  override componentDidCatch(): void { forgetView(); }
  override render(): ReactNode {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="page" role="alert"><h1>I can't show this screen</h1>
        <p className="muted" style={{ margin: '8px 0 18px' }}>If it happens again, update AppAIed on your computer and on this phone.</p>
        <button className="primary" onClick={() => location.reload()}>Open it again</button></main>
    );
  }
}

/** `phone` is null while someone looks around with example jobs. */
function Connected({ phone, lost }: { phone: Known | null; lost: () => void }) {
  const [remote, setRemote] = useState<Remote | null>(null);
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let off = (): void => undefined;
    void (phone ? createRemote(phone) : createDemo()).then(r => {
      (window as unknown as { appaiedBridge: unknown }).appaiedBridge = r.bridge;
      off = r.onChange(() => { if (r.status() === 'gone') lost(); else draw(); });
      const back = (): void => { if (document.visibilityState === 'visible' && r.status() !== 'here') r.again(); };
      document.addEventListener('visibilitychange', back);
      window.addEventListener('online', back);
      navigator.serviceWorker?.addEventListener('message', e => { if (e.data === 'inbox') r.openInbox(); });
      if (STORE) void import('./native.ts').then(n => n.startInApp(() => r.openInbox()));
      setRemote(r);
    });
    return () => off();
  }, []);
  if (!remote) return null;
  const status = remote.status();
  const n = remote.waiting();
  const old = remote.tooOld();
  return (
    <>
      <header className="top"><Brand />{phone ? <span className={`dot ${status}`} role="status">{SAYS[status]}</span> : <span className="dot">Example</span>}</header>
      {!phone && <p className="away row spread"><span>These jobs are made up, and nothing is sent.</span><button className="link" onClick={lost}>Connect your computer</button></p>}
      {status === 'away' && <p className="away" role="status">{n ? `${n === 1 ? 'Your last tap is' : `Your last ${n} taps are`} saved. Your computer does ${n === 1 ? 'it' : 'them'} when it's back.` : 'Turn on your computer and open AppAIed. What you tap now waits for it, for up to a day.'}</p>}
      {old && <p className="away" role="alert">{TOO_OLD[old]}</p>}
      {remote.refused() && <p className="away" role="alert">{remote.refused()}</p>}
      {phone && <AskToNotify remote={remote} pushKey={phone.pushKey} />}
      <App />
    </>
  );
}

function Phone() {
  const [phone, setPhone] = useState(known);
  const [lost, setLost] = useState(false);
  const [looking, setLooking] = useState(false);
  if (looking) return <Connected key="example" phone={null} lost={() => setLooking(false)} />;
  if (!phone) return <Welcome lost={lost} look={() => setLooking(true)} connected={p => { keepKnown(p); setPhone(p); }} />;
  return <Connected phone={phone} lost={() => { forgetAll(); setLost(true); setPhone(null); }} />;
}

if (!STORE && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
createRoot(document.getElementById('root')!).render(<Guard><Phone /></Guard>);

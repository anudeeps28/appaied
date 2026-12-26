import { useEffect, useState } from 'react';
import { isCode } from '../link/index.ts';
import { Brand } from '../ui/index.ts';
import { deviceName, isApple, isInstalled } from './device.ts';
import { joinWith } from './remote.ts';
import { Scan } from './Scan.tsx';
import type { Known } from './store.ts';

const codeInLink = (): string => { const code = location.hash.slice(1); return isCode(code) ? code : ''; };

const ShareIcon = () => <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: '-4px' }}><path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1" /></svg>;

/** On an iPhone, notifications only work for apps on the Home Screen, and those keep their own memory. So this comes first. */
function AddFirst({ skip }: { skip: () => void }) {
  return (
    <>
      <h1>Add AppAIed to your Home Screen</h1>
      <p className="soft">Then it opens like any other app and can send you notifications.</p>
      <ol className="ways"><li>Tap <b>Share</b> <ShareIcon /> in Safari.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>AppAIed</b> from your Home Screen. If it asks, scan the code once more.</li></ol>
      <button className="ghost" onClick={skip}>Use it here, without notifications</button>
    </>
  );
}

export function Welcome({ lost, look, connected }: { lost: boolean; /** Opens the screens with example jobs. */ look: () => void; connected: (phone: Known) => void }) {
  const [code, setCode] = useState(codeInLink);
  const [here, setHere] = useState(!isApple || isInstalled());
  const [scanning, setScanning] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!code || !here) return;
    let over = false;
    setProblem('');
    joinWith(code, deviceName()).then(phone => { if (!over) { history.replaceState(null, '', '/'); connected(phone); } }, (error: Error) => { if (!over) { setProblem(error.message); setCode(''); } });
    return () => { over = true; };
  }, [code, here]);
  return (
    <main className="welcome">
      <Brand />
      <div className="middle">
        {scanning ? <Scan found={c => { setScanning(false); setCode(c); }} cancel={() => setScanning(false)} />
          : code && !here ? <AddFirst skip={() => setHere(true)} />
            : code ? <><h1>Connecting to your computer…</h1><p className="soft" role="status">This takes a few seconds.</p></>
              : <>
                <h1>{lost ? 'This phone was disconnected' : 'Your job applications, from anywhere'}</h1>
                <p className="soft">{lost ? 'Your computer no longer knows it. You can connect it again.' : 'Your computer finds the jobs and fills in the forms. You say yes and submit from here.'}</p>
                {problem && <p className="notice" role="alert">{problem}</p>}
                <ol className="ways"><li>Open AppAIed on your computer.</li><li>Choose <b>My phone</b>, then <b>Connect your phone</b>.</li><li>Scan the code you see there.</li></ol>
                <button className="bright" onClick={() => setScanning(true)}>Scan the code</button>
                <button className="ghost" onClick={look}>Look around with example jobs</button>
              </>}
      </div>
    </main>
  );
}

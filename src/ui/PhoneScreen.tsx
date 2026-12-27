import type { AppView } from '../shared/index.ts';
import { api } from './api.ts';
import { ago, clock, date } from './format.ts';

function Code({ connecting }: { connecting: NonNullable<AppView['phones']['connecting']> }) {
  const { picture, size, until, ready } = connecting;
  return (
    <section className="panel connect" aria-label="Connect a phone">
      <div className="qr">{ready ? <svg role="img" aria-label="Code to scan with your phone" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges"><path d={picture} fill="#12211E" /></svg> : <p className="muted" role="status">Getting your code…</p>}</div>
      <div style={{ flex: '1 1 260px' }}>
        <h2>Scan this with your phone</h2>
        <ol className="points" style={{ margin: '12px 0 16px' }}><li>Open the camera on your phone and point it at the code.</li><li>Tap the link that shows up.</li><li>Follow the steps on your phone.</li></ol>
        <p className="meta">The code works until {clock(until)}. Only scan it with your own phone: it can read your applications and send them.</p>
        <button className="plain" style={{ marginTop: 14 }} onClick={() => void api.stopConnecting()}>Done</button>
      </div>
    </section>
  );
}

export function PhoneScreen({ view }: { view: AppView }) {
  const { connecting, phones } = view.phones;
  return (
    <main className="page">
      <h1>My phone</h1>
      <p className="muted" style={{ margin: '6px 0 24px', maxWidth: '64ch' }}>Say yes to jobs, answer questions and submit from anywhere. This computer does the work, so leave it on, plugged in and with AppAIed open.</p>
      <div className="stack" style={{ gap: 18, maxWidth: 760 }}>
        {connecting ? <Code connecting={connecting} /> : <div><button className={phones.length ? 'plain' : 'primary'} onClick={() => void api.connectPhone()}>{phones.length ? 'Connect another phone' : 'Connect your phone'}</button></div>}
        {phones.length > 0 && <section><h2 style={{ marginBottom: 10 }}>Connected</h2><div className="panel">{phones.map(p => (
          <div key={p.id} className="row spread" style={{ padding: '14px 18px' }}><span><span className="strong" style={{ display: 'block' }}>{p.name}</span><span className="meta" role="status">{p.here ? 'Open right now' : p.seenAt ? `Last used ${ago(p.seenAt) === 'now' ? 'just now' : `${ago(p.seenAt)} ago`}` : `Added ${date(p.addedAt)}`}. Notifications are {p.notifies ? 'on' : 'off'}.</span></span>
            <button className="plain" onClick={() => void api.disconnectPhone(p.id)}>Disconnect</button></div>))}</div>
          <p className="meta" style={{ marginTop: 10 }}>Lost your phone? Disconnect it here, and it can't do anything any more.</p></section>}
        <p className="meta">Keep a laptop's lid open: closing it puts it to sleep. Your taps then wait up to a day. Messages between your phone and this computer are locked on the way.</p>
      </div>
    </main>
  );
}

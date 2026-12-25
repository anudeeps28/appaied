import type { AccountSite, AppView } from '../shared/index.ts';
import { api } from './api.ts';

const NAMES: Record<AccountSite, string> = { linkedin: 'LinkedIn', indeed: 'Indeed' };

function Account({ view, site }: { view: AppView; site: AccountSite }) {
  const { sites } = view.settings;
  const { state, error } = view.jobs.accounts[site];
  const name = NAMES[site];
  const on = sites[site];
  const turn = (next: boolean): void => void api.changeSettings({ sites: { ...sites, [site]: next } });
  const signIn = <button className="plain" disabled={!view.chromeFound} onClick={() => void api.signInTo(site)}>{state === 'waiting' ? 'Open the page again' : `Sign in to ${name}`}</button>;
  const line = state === 'waiting' ? `Sign in on the ${name} page that opened in Chrome. I'll notice when you're in.`
    : state === 'in' ? (on ? `Signed in. I look for jobs on ${name} and fill in its forms.` : `Signed in, but turned off. I leave ${name} alone.`)
      : on ? `I look for jobs on ${name}. Sign in so I can fill in its forms too.` : `Sign in once, and I find jobs and fill in forms on ${name}.`;
  return (
    <section className={`option ${on && state === 'in' ? 'on' : ''}`} aria-label={name} style={{ flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 280px' }}><b>{name}</b><span className="muted" role="status">{line}</span></div>
      <div className="row">
        {state !== 'in' && signIn}
        {state === 'waiting' && <button className="plain" onClick={() => void api.saidSignedIn(site)}>I'm signed in</button>}
        {state === 'in' && <button className="plain" onClick={() => turn(!on)}>{on ? 'Turn off' : 'Turn on'}</button>}
      </div>
      {error && state === 'out' && <p className="notice" role="alert" style={{ flex: '1 1 100%' }}>{error}</p>}
    </section>
  );
}

export function SitesStep({ view }: { view: AppView }) {
  return (
    <div className="stack" style={{ gap: 12 }}>
      <section className="option on" aria-label="Greenhouse"><div className="grow"><b>Greenhouse</b><span className="muted">Many companies take applications here. It needs no account.</span></div><span className="tag good">Ready</span></section>
      <Account view={view} site="linkedin" />
      <Account view={view} site="indeed" />
      <p className="muted">LinkedIn and Indeed don't allow tools like this one, so they could limit your account. If you don't want that risk, skip them. You can add them later.</p>
    </div>
  );
}

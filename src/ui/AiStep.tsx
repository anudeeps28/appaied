import type { AiStatus, AppView } from '../shared/index.ts';
import { api, onPhone } from './api.ts';

type State = AiStatus['state'];
const TEXT: Record<State, [string, string]> = {
  checking: ['Looking for it…', ''],
  ready: ['Found on this computer', 'Ready'],
  sign_in: ['Found on this computer, but not signed in', 'Sign in needed'],
  signing_in: ['Finish signing in on the page that opened in your browser. I’ll carry on by myself.', 'Waiting for you'],
  missing: ['Not on this computer yet. The Claude desktop app is a different program.', 'Not found'],
  installing: ['Installing it from Anthropic. This can take a few minutes.', 'Installing…'],
  outdated: ['The version on this computer is too old for me to use', 'Update needed'],
  broken: ['The copy on this computer won’t open. I can install a new one for you.', 'Needs a fresh install'],
  limit: ['Your plan limit is reached for now', 'Limit reached'],
};
/** The one button that gets the person past each state. */
const NEXT: Partial<Record<State, [string, () => void]>> = {
  sign_in: ['Sign in', () => void api.signInToAi()],
  signing_in: ['Open the page again', () => void api.signInToAi()],
  missing: ['Install Claude Code', () => void api.installAi()],
  outdated: ['Update Claude Code', () => void api.installAi()],
  broken: ['Install Claude Code', () => void api.installAi()],
};
const NOTICE: Partial<Record<State, string>> = {
  sign_in: 'Claude Code is signed out.', signing_in: 'Finish signing in to Claude in your browser.', missing: 'I can’t find Claude Code on this computer.',
  installing: 'Installing Claude Code. This can take a few minutes.', outdated: 'Claude Code is too old for me to use.', broken: 'Claude Code isn’t starting.',
  limit: 'Your Claude plan’s limit is reached. I’ll carry on once it resets.',
};

function Buttons({ state }: { state: State }) {
  const next = NEXT[state];
  const canCheck = state !== 'signing_in' && state !== 'installing';
  return (
    <>
      {next && <button className={state === 'signing_in' ? 'plain' : 'primary'} onClick={next[1]}>{next[0]}</button>}
      {canCheck && <button className="plain" disabled={state === 'checking'} onClick={() => void api.checkAi()}>{state === 'checking' ? 'Checking…' : 'Check again'}</button>}
    </>
  );
}

export function AiStep({ view }: { view: AppView }) {
  const { state, checkedAt } = view.ai;
  const [sub, tag] = TEXT[state];
  const time = checkedAt && new Date(checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className={`option ${state === 'ready' ? 'on' : ''}`}><span className="grow"><b>Claude Code</b><span className="muted">{sub}</span></span><span className={`tag ${state === 'ready' ? 'good' : ''}`} role="status">{tag}</span></div>
      {state !== 'ready' && <div className="row"><Buttons state={state} />{time && state !== 'checking' && <span className="meta" role="status">Last checked at {time}</span>}</div>}
      <p className="meta">Works with a paid Claude plan or your own API key, whichever Claude Code is signed in with. It reads your resume and answers to fill in forms.</p>
    </div>
  );
}

export function AiNotice({ view }: { view: AppView }) {
  const { state } = view.ai;
  if (!NOTICE[state]) return null;
  return <div className="notice" style={{ borderRadius: 0, borderWidth: '0 0 1px' }}><span role="status">{NOTICE[state]}{onPhone() && state !== 'limit' && ' You can fix this in AppAIed on your computer.'}</span>{!onPhone() && <span className="row"><Buttons state={state} /></span>}</div>;
}

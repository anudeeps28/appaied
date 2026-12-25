import type { AccountSite, AppView, ResumeFacts, Settings } from './types.ts';

/** Everything the screens can ask the app to do. Each call is checked again in the main process. */
export interface Api {
  view(): Promise<AppView>;
  onView(listener: (view: AppView) => void): void;
  onPicture(listener: (jpeg: string) => void): void;
  /** The person clicked a notification. */
  onInbox(listener: () => void): void;
  checkAi(): Promise<void>;
  signInToAi(): Promise<void>;
  installAi(): Promise<void>;
  restartToUpdate(): Promise<void>;
  openHelp(topic: 'claude' | 'chrome'): Promise<void>;
  chooseResume(): Promise<void>;
  /** Reads the resume already chosen again. */
  rereadResume(): Promise<void>;
  /** Stops waiting for the resume to be read, so the person can type the basics. */
  fillInMyself(): Promise<void>;
  changeFacts(change: Partial<ResumeFacts>): Promise<void>;
  openResume(): Promise<void>;
  changeSettings(change: Partial<Settings>): Promise<void>;
  /** Opens the site's sign-in page and turns the site on once the person is in. */
  signInTo(site: AccountSite): Promise<void>;
  /** The person says they are signed in, for when the app can't tell. */
  saidSignedIn(site: AccountSite): Promise<void>;
  openSite(site: AccountSite): Promise<void>;
  changeAnswer(id: string, change: { value?: string; alwaysAsk?: boolean }): Promise<void>;
  removeAnswer(id: string): Promise<void>;
  checkNow(): Promise<void>;
  search(query: string): Promise<void>;
  applyToLink(url: string): Promise<void>;
  applyTo(ids: string[]): Promise<void>;
  skipJob(id: string): Promise<void>;
  undoJob(id: string): Promise<void>;
  answer(id: string, key: string, value: string, remember: boolean): Promise<void>;
  edit(id: string, key: string, value: string): Promise<void>;
  submit(id: string): Promise<void>;
  drop(id: string): Promise<void>;
  undoDrop(id: string): Promise<void>;
  retry(id: string): Promise<void>;
  openInBrowser(id: string): Promise<void>;
  handBack(id: string): Promise<void>;
  markSent(id: string): Promise<void>;
  openLetter(id: string): Promise<void>;
  setOutcome(id: string, state: 'submitted' | 'interview' | 'closed', nextStep: string): Promise<void>;
  pause(on: boolean): Promise<void>;
  takeOver(on: boolean): Promise<void>;
  report(): Promise<string>;
  saveReport(): Promise<void>;
  /** Shows a code that a phone can scan. */
  connectPhone(): Promise<void>;
  stopConnecting(): Promise<void>;
  disconnectPhone(id: string): Promise<void>;
}

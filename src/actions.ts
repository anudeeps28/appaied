import type { Ai } from './ai/index.ts';
import type { Applications } from './applications/index.ts';
import type { Calls } from './calls.ts';
import type { Jobs } from './jobs/index.ts';
import type { Phones } from './phone/index.ts';
import type { Profile } from './profile/index.ts';
import type { AppView } from './shared/index.ts';
import type { Updates } from './updates.ts';

/** What only the computer's own windows can do. */
export interface Desk {
  openHelp(topic: 'claude' | 'chrome'): Promise<void>;
  openPath(path: string): Promise<void>;
  pickResume(): Promise<string | null>;
  saveText(name: string, text: string): Promise<void>;
}

interface Options {
  parts: { ai: Ai; jobs: Jobs; applications: Applications; profile: Profile; phones: Phones; updates: Updates };
  desk: Desk;
  view(): AppView;
  report(): Promise<string>;
}

/** What each request does. `calls.ts` has checked it by the time it gets here. */
export function createActions({ parts, desk, view, report }: Options): Calls {
  const { ai, jobs, applications, profile, phones, updates } = parts;
  return {
    view: async () => view(),
    checkAi: async () => { updates.check(); await ai.check(); }, // A newer version may be what gets them past this.
    signInToAi: () => ai.signIn(),
    installAi: () => ai.install(),
    restartToUpdate: async () => updates.restart(),
    openHelp: topic => desk.openHelp(topic),
    async chooseResume() { const path = await desk.pickResume(); if (path) await profile.addResume(path); },
    rereadResume: () => profile.rereadResume(),
    fillInMyself: async () => profile.fillInMyself(),
    changeFacts: async change => profile.changeFacts(change),
    async openResume() { const resume = profile.resume(); if (resume) await desk.openPath(resume.path); },
    changeSettings: async change => profile.changeSettings(change),
    signInTo: site => jobs.signIn(site),
    saidSignedIn: async site => jobs.saidSignedIn(site),
    openSite: site => jobs.openSite(site),
    changeAnswer: async (id, change) => profile.changeAnswer(id, change),
    removeAnswer: async id => profile.removeAnswer(id),
    checkNow: () => jobs.check(),
    search: query => jobs.search(query),
    applyToLink: async url => applications.add(jobs.approve([jobs.addLink(url).id])),
    applyTo: async ids => applications.add(jobs.approve(ids)),
    skipJob: async id => jobs.skip(id),
    async undoJob(id) {
      if (!applications.dropJob(id)) throw new Error('This application has moved on. Look at it again in your inbox.');
      jobs.undo(id);
    },
    answer: async (id, key, value, remember) => applications.answer(id, key, value, remember),
    edit: async (id, key, value) => applications.edit(id, key, value),
    submit: async id => applications.submit(id),
    drop: async id => applications.drop(id),
    undoDrop: async id => applications.undoDrop(id),
    retry: async id => applications.retry(id),
    openInBrowser: id => applications.openForPerson(id),
    handBack: async id => applications.handBack(id),
    markSent: async id => applications.markSent(id),
    async openLetter(id) { const path = await applications.letterFile(id); if (path) await desk.openPath(path); },
    setOutcome: async (id, state, nextStep) => applications.setOutcome(id, state, nextStep),
    pause: async on => applications.pause(on),
    takeOver: on => applications.takeOver(on),
    report,
    saveReport: async () => desk.saveText('appaied-problem-report.txt', await report()),
    connectPhone: () => phones.connect(),
    stopConnecting: async () => phones.stopConnecting(),
    disconnectPhone: async id => phones.disconnect(id),
  };
}

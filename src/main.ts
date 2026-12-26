import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, Notification, powerMonitor, safeStorage, shell } from 'electron';
import { createAi } from './ai/index.ts';
import { createApplications } from './applications/index.ts';
import { createBrowser } from './browser/index.ts';
import { createAwake } from './awake.ts';
import { createRun } from './calls.ts';
import { serve } from './ipc.ts';
import { loadSurely } from './loading.ts';
import { createJobs } from './jobs/index.ts';
import { createNews } from './news.ts';
import { createPhones } from './phone/index.ts';
import { createProfile } from './profile/index.ts';
import { createLog, isUnreadable, type AppView, type Cipher, type Log } from './shared/index.ts';
import { createReports } from './reports.ts';
import { createUpdates } from './updates.ts';

const HELP = {
  claude: 'https://code.claude.com/docs/en/quickstart',
  chrome: 'https://www.google.com/chrome/',
};

// Tests point the app at a folder and a stand-in for Claude. Neither works in the packaged app.
const testDir = app.isPackaged ? undefined : process.env.APPAIED_DATA_DIR;
const testClaude = app.isPackaged ? undefined : process.env.APPAIED_CLAUDE_PATH;
if (testDir) app.setPath('userData', testDir);
app.setAppUserModelId('io.github.anudeeps28.appaied'); // Windows shows no notifications without it.

/** Where phones and this computer meet. A test copy only uses one of its own. */
const PHONE_URL = 'https://appaied-phone.pages.dev';
const phoneUrl = testDir ? process.env.APPAIED_PHONE_URL ?? '' : PHONE_URL;

const SHOW_ANYWAY_MS = 3000;
/** Closing Chrome gets 3 seconds. After this long something hangs, and everything is saved, so the app just stops. */
const QUIT_ANYWAY_MS = 5000;

let window: BrowserWindow | null = null;
let openWindow = (): void => undefined; // Set once the app has started.

function createWindow(log: Log): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 420, minHeight: 560, title: 'AppAIed', backgroundColor: '#F1F5F3', show: false,
    webPreferences: { preload: join(import.meta.dirname, '../preload/preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // The ready signal can go missing, for example when Chrome's network part restarts. Never leave someone with no window.
  const show = (): void => { if (!win.isDestroyed() && !win.isVisible()) win.show(); };
  const fallback = setTimeout(show, SHOW_ANYWAY_MS);
  win.once('ready-to-show', show);
  win.on('closed', () => { clearTimeout(fallback); window = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
  const load = (): void => void loadSurely(() => (devUrl ? win.loadURL(devUrl) : win.loadFile(join(import.meta.dirname, '../renderer/index.html'))),
    { gone: () => win.isDestroyed(), onRetry: tries => log.write({ step: 'window_reload', note: `try ${tries}` }) })
    .then(ok => log.write({ step: 'window', note: ok ? 'loaded' : 'never loaded' }));
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || win.isDestroyed()) return;
    log.write({ step: 'window_crashed', note: reason });
    setTimeout(load, 500);
  });
  load();
  return win;
}

async function makeLetter(text: string, name: string): Promise<string> {
  const safe = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = `<meta charset="utf-8"><body style="font:11.5pt/1.5 Georgia,serif;white-space:pre-wrap;margin:0">${safe}</body>`;
  const page = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  try {
    await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdf = await page.webContents.printToPDF({ pageSize: 'Letter', margins: { top: 1, bottom: 1, left: 1, right: 1 } });
    const folder = join(app.getPath('userData'), 'files', 'letters');
    mkdirSync(folder, { recursive: true });
    const path = join(folder, `${name}.pdf`);
    writeFileSync(path, pdf);
    return path;
  } finally {
    page.destroy();
  }
}

async function openPath(path: string): Promise<void> {
  const problem = await shell.openPath(path);
  if (problem) throw new Error('I could not open that file.');
}

function start(): void {
  const dir = app.getPath('userData');
  // Nothing is sent before the settings are open, because until then nobody has said yes.
  let mayReport = (): boolean => false;
  const reports = createReports({ version: app.getVersion(), system: `${process.platform} ${process.getSystemVersion()}`, allowed: () => mayReport() });
  let lost = false;
  const log = createLog(join(dir, 'logs', 'appaied.log'), entry => { reports.note(entry); lost ||= isUnreadable(entry.step); });
  if (!safeStorage.isEncryptionAvailable()) {
    dialog.showErrorBox('AppAIed cannot start', "This computer's secure storage is not available, so your answers can't be kept safely.");
    app.quit();
    return;
  }
  const cipher: Cipher = { encrypt: s => safeStorage.encryptString(s), decrypt: b => safeStorage.decryptString(b) };
  const ai = createAi({ workDir: join(dir, 'claude'), log, ...(testClaude ? { claudePath: testClaude } : {}) });
  const browser = createBrowser({ profileDir: join(dir, 'chrome'), log, headless: testDir !== undefined });
  const profile = createProfile({ dir, cipher, ai, log });
  mayReport = () => profile.settings().sendReports;
  const jobs = createJobs({ dir, cipher, ai, browser, profile, log });
  const applications = createApplications({
    dir, cipher, ai, browser, profile, log, makeLetter,
    onPicture: jpeg => window?.webContents.send('picture', jpeg.toString('base64')),
    ...(testDir ? { gapMs: 0 } : {}),
  });

  const phones = createPhones({ dir, cipher, log, url: phoneUrl, look: () => view(), run: (name, args) => run(name, args) });
  const awake = createAwake(() => phones.view().phones.length > 0);
  const updates = createUpdates({ log, onReady: () => push() });

  const view = (): AppView => {
    const resume = profile.resume();
    return {
      settings: profile.settings(), ai: ai.status(), chromeFound: browser.chromeFound(), update: updates.ready(), canReport: reports.possible,
      resume: resume && { name: resume.name, addedAt: resume.addedAt, summary: resume.summary, facts: resume.facts },
      reading: profile.reading(),
      savedAnswers: profile.answers(), jobs: jobs.view(), applications: applications.list(), live: applications.live(),
      phones: phones.view(),
    };
  };
  const news = createNews();
  let notice: Notification | null = null; // Kept, or the click on it can get lost.
  const tell = (): void => {
    const latest = news(jobs.view().jobs, applications.list());
    if (!latest || window?.isFocused()) return; // They are at the computer and can see it.
    void phones.notify(latest);
    if (testDir || !Notification.isSupported()) return;
    notice = new Notification(latest);
    notice.on('click', () => { openWindow(); window?.webContents.send('inbox'); });
    notice.show();
  };
  let queued = false;
  const push = (): void => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; tell(); awake.update(); phones.changed(); window?.webContents.send('view', view()); }, 60);
  };
  [ai, profile, jobs, applications, phones].forEach(part => part.onChange(push));

  const report = async (): Promise<string> =>
    [`AppAIed ${app.getVersion()} on ${process.platform} ${process.getSystemVersion()}`, `Claude Code: ${ai.status().state}`, '', log.read().split('\n').slice(-400).join('\n')].join('\n');

  const run = createRun({
    view: async () => view(),
    checkAi: async () => { updates.check(); await ai.check(); }, // A newer version may be what gets them past this.
    signInToAi: () => ai.signIn(),
    installAi: () => ai.install(),
    restartToUpdate: async () => updates.restart(),
    openHelp: topic => shell.openExternal(HELP[topic]),
    async chooseResume() {
      const testFile = testDir ? process.env.APPAIED_RESUME : undefined;
      const picked = testFile ? { filePaths: [testFile] } : await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Resume', extensions: ['pdf', 'docx'] }] });
      if (picked.filePaths[0]) await profile.addResume(picked.filePaths[0]);
    },
    rereadResume: () => profile.rereadResume(),
    fillInMyself: async () => profile.fillInMyself(),
    changeFacts: async change => profile.changeFacts(change),
    async openResume() { const resume = profile.resume(); if (resume) await openPath(resume.path); },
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
    async openLetter(id) { const path = await applications.letterFile(id); if (path) await openPath(path); },
    setOutcome: async (id, state, nextStep) => applications.setOutcome(id, state, nextStep),
    pause: async on => applications.pause(on),
    takeOver: on => applications.takeOver(on),
    report,
    async saveReport() {
      const { filePath } = await dialog.showSaveDialog({ defaultPath: 'appaied-problem-report.txt' });
      if (filePath) { writeFileSync(filePath, await report()); shell.showItemInFolder(filePath); }
    },
    connectPhone: () => phones.connect(),
    stopConnecting: async () => phones.stopConnecting(),
    disconnectPhone: async id => phones.disconnect(id),
  }, (name, error) => log.write({ step: `call_${name}`, error }));
  serve(() => window, run);

  window = createWindow(log);
  openWindow = () => { if (window) { window.show(); window.focus(); } else window = createWindow(log); };
  if (lost) void dialog.showMessageBox({ type: 'warning', message: "Some of what AppAIed saved couldn't be opened", detail: 'I went back to an earlier copy where I had one. Please check your settings, your answers and your applications. The files I could not open are kept.' });
  tell(); // What is already waiting is no news.
  void ai.check();
  jobs.start();
  applications.start();
  updates.start();
  phones.start();
  awake.update();
  powerMonitor.on('resume', () => { void ai.check(); phones.again(); });
  app.on('activate', () => openWindow());

  let closing = false;
  app.on('before-quit', event => {
    if (closing) return;
    closing = true;
    event.preventDefault();
    jobs.stop();
    applications.stop();
    phones.stop();
    awake.stop();
    log.write({ step: 'quit' });
    setTimeout(() => { log.write({ step: 'quit', note: 'took too long' }); process.kill(process.pid, 'SIGKILL'); }, QUIT_ANYWAY_MS);
    // Everything is already saved by now, so leave at once.
    void browser.close().catch(error => log.write({ step: 'quit', error })).finally(() => app.exit(0));
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => openWindow());
  // On a Mac the checks go on with the window closed; elsewhere closing the window quits.
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  void app.whenReady().then(start);
} else app.quit();

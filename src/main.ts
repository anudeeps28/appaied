import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, powerMonitor, safeStorage, shell } from 'electron';
import { createAi } from './ai/index.ts';
import { createApplications } from './applications/index.ts';
import { createBrowser } from './browser/index.ts';
import { serve } from './ipc.ts';
import { createJobs, LINKEDIN_LOGIN } from './jobs/index.ts';
import { createProfile } from './profile/index.ts';
import { createLog, type AppView, type Cipher } from './shared/index.ts';
import { createUpdates } from './updates.ts';

const HELP = {
  claude: 'https://code.claude.com/docs/en/quickstart',
  connect_indeed: 'https://claude.ai/settings/connectors',
  chrome: 'https://www.google.com/chrome/',
};
const SIGN_IN = { linkedin: LINKEDIN_LOGIN, indeed: 'https://secure.indeed.com/auth' };

// Tests point the app at a folder and a stand-in for Claude. Neither works in the packaged app.
const testDir = app.isPackaged ? undefined : process.env.APPAIED_DATA_DIR;
const testClaude = app.isPackaged ? undefined : process.env.APPAIED_CLAUDE_PATH;
if (testDir) app.setPath('userData', testDir);

let window: BrowserWindow | null = null;

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360, height: 900, minWidth: 420, minHeight: 560, title: 'AppAIed', backgroundColor: '#F1F5F3', show: false,
    webPreferences: { preload: join(import.meta.dirname, '../preload/preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { window = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  if (process.env.ELECTRON_RENDERER_URL && !app.isPackaged) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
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
  const log = createLog(join(dir, 'logs', 'appaied.log'));
  if (!safeStorage.isEncryptionAvailable()) {
    dialog.showErrorBox('AppAIed cannot start', "This computer's secure storage is not available, so your answers can't be kept safely.");
    app.quit();
    return;
  }
  const cipher: Cipher = { encrypt: s => safeStorage.encryptString(s), decrypt: b => safeStorage.decryptString(b) };
  const ai = createAi({ workDir: join(dir, 'claude'), log, ...(testClaude ? { claudePath: testClaude } : {}) });
  const browser = createBrowser({ profileDir: join(dir, 'chrome'), log, headless: testDir !== undefined });
  const profile = createProfile({ dir, cipher, ai, log });
  const jobs = createJobs({ dir, cipher, ai, browser, profile, log });
  const applications = createApplications({
    dir, cipher, ai, browser, profile, log, makeLetter,
    onPicture: jpeg => window?.webContents.send('picture', jpeg.toString('base64')),
    ...(testDir ? { gapMs: 0 } : {}),
  });

  const updates = createUpdates({ log, onReady: () => push() });

  const view = (): AppView => {
    const resume = profile.resume();
    return {
      settings: profile.settings(), ai: ai.status(), chromeFound: browser.chromeFound(), update: updates.ready(),
      resume: resume && { name: resume.name, addedAt: resume.addedAt, summary: resume.summary },
      savedAnswers: profile.answers(), jobs: jobs.view(), applications: applications.list(), live: applications.live(),
    };
  };
  let queued = false;
  const push = (): void => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; window?.webContents.send('view', view()); }, 60);
  };
  [ai, profile, jobs, applications].forEach(part => part.onChange(push));

  const report = async (): Promise<string> =>
    [`AppAIed ${app.getVersion()} on ${process.platform} ${process.getSystemVersion()}`, `Claude Code: ${ai.status().state}`, '', log.read().split('\n').slice(-400).join('\n')].join('\n');

  serve(() => window, {
    view: async () => view(),
    checkAi: async () => { await ai.check(); },
    signInToAi: () => ai.signIn(),
    installAi: () => ai.install(),
    restartToUpdate: async () => updates.restart(),
    openHelp: topic => shell.openExternal(HELP[topic]),
    async chooseResume() {
      const testFile = testDir ? process.env.APPAIED_RESUME : undefined;
      const picked = testFile ? { filePaths: [testFile] } : await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Resume', extensions: ['pdf', 'docx'] }] });
      if (picked.filePaths[0]) await profile.addResume(picked.filePaths[0]);
    },
    async openResume() { const resume = profile.resume(); if (resume) await openPath(resume.path); },
    changeSettings: async change => profile.changeSettings(change),
    signInTo: site => browser.openForPerson(SIGN_IN[site]),
    changeAnswer: async (id, change) => profile.changeAnswer(id, change),
    removeAnswer: async id => profile.removeAnswer(id),
    checkNow: () => jobs.check(),
    search: query => jobs.search(query),
    applyToLink: async url => applications.add(jobs.approve([jobs.addLink(url).id])),
    applyTo: async ids => applications.add(jobs.approve(ids)),
    skipJob: async id => jobs.skip(id),
    async undoJob(id) {
      const started = applications.list().find(a => a.job.id === id && a.state === 'approved');
      if (started) applications.drop(started.id);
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
  }, (name, error) => log.write({ step: `call_${name}`, error }));

  window = createWindow();
  void ai.check();
  jobs.start();
  applications.start();
  updates.start();
  powerMonitor.on('resume', () => { void ai.check(); });
  app.on('activate', () => { window ??= createWindow(); });

  let closing = false;
  app.on('before-quit', event => {
    if (closing) return;
    closing = true;
    event.preventDefault();
    jobs.stop();
    applications.stop();
    // Everything is already saved by now, so leave at once.
    void browser.close().finally(() => app.exit(0));
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => { window ??= createWindow(); window.show(); window.focus(); });
  // On a Mac the checks go on with the window closed; elsewhere closing the window quits.
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  void app.whenReady().then(start);
} else app.quit();

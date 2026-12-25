import { app } from 'electron';
import electronUpdater from 'electron-updater';
import type { Log } from './shared/index.ts';

const EVERY_MS = 60 * 60 * 1000;

export interface Updates { start(): void; check(): void; ready(): string | null; restart(): void }

/** Downloads newer versions from the project's GitHub releases. They install when the app closes, or at once on request. */
export function createUpdates({ log, onReady }: { log: Log; onReady: () => void }): Updates {
  let version: string | null = null;
  const { autoUpdater } = electronUpdater;
  const check = (): void => { autoUpdater.checkForUpdates().catch(() => undefined); }; // The error event below reports it.
  return {
    start() {
      if (!app.isPackaged) return;
      autoUpdater.logger = null;
      autoUpdater.requestHeaders = { 'x-user-staging-id': 'none' }; // By default it sends an ID made for this computer.
      autoUpdater.on('error', error => log.write({ step: 'update', error }));
      autoUpdater.on('update-downloaded', info => {
        version = info.version;
        log.write({ step: 'update', note: `${info.version} ready` });
        onReady();
      });
      check();
      setInterval(check, EVERY_MS);
    },
    check: () => { if (app.isPackaged) check(); },
    ready: () => version,
    restart: () => { if (version) autoUpdater.quitAndInstall(true, true); },
  };
}

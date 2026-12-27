import { ipcMain, type BrowserWindow } from 'electron';
import type { Reply, Run } from './calls.ts';

/** Takes requests from the app's own window, and from nothing else. */
export function serve(window: () => BrowserWindow | null, run: Run): void {
  ipcMain.handle('call', async (event, name: unknown, args: unknown): Promise<Reply> =>
    (event.senderFrame === window()?.webContents.mainFrame ? run(name, args) : { ok: false, error: 'Not allowed.' }));
}

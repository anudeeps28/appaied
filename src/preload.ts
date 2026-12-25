import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('appaiedBridge', {
  call: (name: string, args: unknown[]): Promise<unknown> => ipcRenderer.invoke('call', name, args),
  onView: (listener: (view: unknown) => void): void => { ipcRenderer.on('view', (_e, view) => listener(view)); },
  onInbox: (listener: () => void): void => { ipcRenderer.on('inbox', () => listener()); },
  onPicture: (listener: (jpeg: string) => void): void => { ipcRenderer.on('picture', (_e, jpeg: string) => listener(jpeg)); },
});

import { useEffect, useRef, useState } from 'react';
import { isCode } from '../link/index.ts';
import { mailbox } from './store-app.ts';

const EVERY_MS = 180;

/** Reads the code on the computer's screen with the camera. */
export function Scan({ found, cancel }: { found: (code: string) => void; cancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let over = false;
    const start = async (): Promise<void> => {
      const { default: read } = await import('jsqr');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (over || !video.current) { stream.getTracks().forEach(t => t.stop()); return; }
      video.current.srcObject = stream;
      await video.current.play();
      const canvas = document.createElement('canvas');
      const pen = canvas.getContext('2d', { willReadFrequently: true })!;
      timer = setInterval(() => {
        const v = video.current;
        if (!v?.videoWidth) return;
        canvas.width = v.videoWidth;
        canvas.height = v.videoHeight;
        pen.drawImage(v, 0, 0);
        const text = read(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data ?? '';
        const code = text.split('#')[1] ?? '';
        if (text.startsWith(`${mailbox()}/`) && isCode(code)) { clearInterval(timer); found(code); }
      }, EVERY_MS);
    };
    start().catch(() => { if (!over) setProblem('I can’t use the camera. Allow it for AppAIed in your phone’s settings, then try again.'); });
    return () => { over = true; clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); };
  }, []);
  return (
    <div className="scan">
      {problem ? <p className="notice" role="alert">{problem}</p> : <video ref={video} playsInline muted aria-label="Camera" />}
      <p>Point your phone at the code in AppAIed on your computer, under <b>My phone</b>.</p>
      <button className="ghost" onClick={cancel}>Cancel</button>
    </div>
  );
}

import type { Log } from './log.ts';

const STEP = /_unreadable$/;

/** Writes down that saved data could not be opened. */
export const unreadable = (log: Log, name: string) => (error: unknown, restored: boolean): void =>
  log.write({ step: `${name}_unreadable`, note: restored ? 'went back to the earlier copy' : 'started empty', error });

/** Whether a log line says so, for whoever has to tell the person. */
export const isUnreadable = (step: string): boolean => STEP.test(step);

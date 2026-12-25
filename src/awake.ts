import { powerMonitor, powerSaveBlocker } from 'electron';

/** Keeps the computer from falling asleep while a phone is connected and it is plugged in. The screen may still turn off. */
export function createAwake(wanted: () => boolean): { update(): void; stop(): void } {
  let blocker: number | null = null;
  const update = (): void => {
    const on = wanted() && !powerMonitor.isOnBatteryPower();
    if (on && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
    if (!on && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
  };
  powerMonitor.on('on-ac', update);
  powerMonitor.on('on-battery', update);
  return { update, stop() { if (blocker !== null) powerSaveBlocker.stop(blocker); blocker = null; } };
}

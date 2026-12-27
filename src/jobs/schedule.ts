/** When the automatic checks run, by the clock on the person's computer: one to start the day, one to end it, three between. */
export const CHECK_HOURS = [8, 11, 14, 17, 20];
/** A check this shortly before a set time counts as that one. */
const CLOSE_ENOUGH = 3_600_000;

const timesOn = (now: number, daysAhead: number): number[] => {
  const d = new Date(now);
  return CHECK_HOURS.map(hour => new Date(d.getFullYear(), d.getMonth(), d.getDate() + daysAhead, hour).getTime());
};

/** The next check. In the past or now means it is due: the computer was off or asleep at a set time today, and one check catches up. */
export function nextCheck(last: number | null, now = Date.now()): number {
  if (last === null) return now;
  const missed = timesOn(now, 0).filter(t => t <= now).at(-1);
  if (missed !== undefined && last <= missed - CLOSE_ENOUGH) return missed;
  return [...timesOn(now, 0), ...timesOn(now, 1)].find(t => t > now)!;
}

const RETRY_MS = 5 * 60_000;
const MOST_RETRY_MS = 3_600_000;
/** How long to wait after a check without a connection: 5 minutes, then longer each time, up to an hour. */
export const retryIn = (timesBefore: number): number => Math.min(MOST_RETRY_MS, RETRY_MS * 2 ** Math.min(timesBefore, 10));

export const sameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString();

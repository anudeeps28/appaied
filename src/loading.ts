const TRY_AGAIN_MS = 2500;
const AFTER_FAILURE_MS = 300;
const MOST_TRIES = 8;

const wait = (ms: number): Promise<false> => new Promise(resolve => { setTimeout(() => resolve(false), ms); });

/**
 * Loads the app's page and starts over when it hangs or fails. The part of Chromium that loads pages can crash at start,
 * for example after a long wait for the Mac's keychain, and the page then stays blank for good without any error.
 */
export async function loadSurely(load: () => Promise<void>, options: { gone: () => boolean; onRetry: (tries: number) => void; waitMs?: number }): Promise<boolean> {
  for (let tries = 1; tries <= MOST_TRIES && !options.gone(); tries += 1) {
    const loaded = await Promise.race([
      load().then(() => true, () => wait(AFTER_FAILURE_MS)),
      wait((options.waitMs ?? TRY_AGAIN_MS) * tries), // A slow computer gets longer each time.
    ]);
    if (loaded) return true;
    options.onRetry(tries);
  }
  return false;
}

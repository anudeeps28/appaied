const env = import.meta.env as { VITE_STORE?: string; VITE_PUSH?: string } | undefined;
/** True in the App Store and Play Store apps, which bring their own copy of the page. */
export const STORE = env?.VITE_STORE === 'yes';
/** Store apps can only get notifications once Apple's and Google's keys are in place. */
export const STORE_PUSH = STORE && env?.VITE_PUSH === 'yes';
/** Where the mailbox is, and what the code on the computer's screen starts with. */
export const mailbox = (): string => (STORE ? 'https://appaied-phone.pages.dev' : location.origin);

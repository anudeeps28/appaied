# ui

The screens: Setup, Inbox, Find jobs, Applying now, Applications, My answers, My phone. The phone shows the same ones, except Setup and My phone.

## Interface

**Inputs:** the `AppView` and live pictures, through the `Bridge` at `window.appaiedBridge`.
**Outputs:** calls on `Api`; it writes no files.
**Callable parts:** `src/ui/index.ts` (`App`, `Brand`, `Bridge`), used by `web`; `src/ui/main.tsx`, loaded by `src/ui/index.html` on the computer.
**Never breaks:** it only talks to the app through the bridge; it has no access to files, Claude or the browser.

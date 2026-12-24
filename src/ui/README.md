# ui

The six screens: Setup, Inbox, Find jobs, Applying now, Applications, My answers.

## Interface

**Inputs:** the `AppView` sent by the main process, and live pictures.
**Outputs:** calls on `Api`; it writes no files.
**Callable parts:** `src/ui/main.tsx`, loaded by `src/ui/index.html`. No other module uses it.
**Never breaks:** it only talks to the app through `appaiedBridge`; it has no access to files, Claude or the browser.

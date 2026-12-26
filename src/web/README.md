# web

The page people open on their phone. It shows the `ui` screens and carries every tap to the computer.

## Interface

**Inputs:** the code in the scanned link, views and replies from the computer.
**Outputs:** locked messages to the computer; in the phone's own storage: its code, the last view and a counter.
**Three ways to open it:** the page itself; the store apps in `mobile/`, which carry a copy built with `npm run build:store`; and the example mode (`demo.ts`), which needs no computer and sends nothing.
**Callable parts:** `src/web/main.tsx`, loaded by `src/web/index.html`. Built into `out/phone` by `npm run build:phone`. No other module uses it.
**Never breaks:** it never holds the resume file or a password; disconnecting wipes what it stored; `submit` always says which answers were on the screen.

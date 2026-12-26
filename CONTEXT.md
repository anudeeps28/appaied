# AppAIed

A desktop app that finds jobs, fills in the application forms, and sends nothing until the person says so.

## Architecture map

| Module | Owns | May depend on | Way in |
|---|---|---|---|
| ui | the screens, on the computer and the phone | shared | `src/ui/index.ts` |
| applications | the queue, answers, review and sending | ai, browser, profile, shared | `src/applications/index.ts` |
| jobs | searching, matching, the check timer | ai, browser, profile, shared | `src/jobs/index.ts` |
| profile | settings, resume, saved answers, what counts as sensitive | ai, shared | `src/profile/index.ts` |
| browser | AppAIed's Chrome, reading and filling forms | shared | `src/browser/index.ts` |
| ai | the person's Claude Code | shared | `src/ai/index.ts` |
| phone | the person's phones: connecting them, their taps, notifications | link, shared | `src/phone/index.ts` |
| web | the phone's page: connecting, the way to the computer, the phone look | link, ui, shared | `src/web/main.tsx` |
| link | the locked messages between phone and computer, and the connection | shared | `src/link/index.ts` |
| shared | types, encrypted files, log, errors | — | `src/shared/index.ts` |

The files directly in `src/` start the app and wire the modules together: `main.ts` (start), `calls.ts` (every request, checked), `actions.ts` (what each request does), `ipc.ts` and `preload.ts` (the way from the window), `loading.ts` (the window's page), `awake.ts`, `news.ts` (notifications), `reports.ts` and `updates.ts`. `relay/` is the mailbox the phone and the computer meet at; it runs on Cloudflare and shares no code with the app. `mobile/` holds the App Store and Play Store apps: thin shells around their own copy of `web`. The map is enforced by `.dependency-cruiser.cjs`, from the list in `modules.json`, inside `npm test`; a test compares that list with this table.

## Words

- **Application**: one job the person approved. States: approved, filling, needs_answer, ready, submitting, submitted, interview, closed, skipped, needs_human, failed.
- **Open answer**: a required answer only the person can give. Nothing can be sent while one is open.
- **Agreement**: anything that asks the person to agree, certify or sign. Never ticked by AppAIed, never saved.
- **Sensitive**: legal, salary and personal questions. Answered only from the person's own saved words.
- **Sure**: false means the review shows it in yellow.
- **pressed / maybeSent**: submit was pressed on the site / and it may have gone out. Only the person decides whether to try again.
- **Walk**: going through a form page by page, either to fill it in or to send what was reviewed.
- **Mailbox**: `relay/`. Passes locked messages on and can't read them. Taps wait there for up to a day while the computer is away.
- **Room**: one phone and one computer in the mailbox.
- **Code**: the secret both sides share. Everything else (room, passes, lock) is worked out from it.
- **Seen**: what stands for the answers on the phone's screen. Submit from a phone only sends those exact answers.

# AppAIed

A desktop app that finds jobs, fills in the application forms, and sends nothing until the person says so.

## Architecture map

| Module | Owns | May depend on | Way in |
|---|---|---|---|
| ui | the six screens | shared | `src/ui/main.tsx` |
| applications | the queue, answers, review and sending | ai, browser, profile, shared | `src/applications/index.ts` |
| jobs | searching, matching, the check timer | ai, browser, profile, shared | `src/jobs/index.ts` |
| profile | settings, resume, saved answers, what counts as sensitive | ai, shared | `src/profile/index.ts` |
| browser | AppAIed's Chrome, reading and filling forms | shared | `src/browser/index.ts` |
| ai | the person's Claude Code | shared | `src/ai/index.ts` |
| shared | types, encrypted files, log, errors | — | `src/shared/index.ts` |

`src/main.ts`, `src/ipc.ts` and `src/preload.ts` start the app and wire the modules together. The map is enforced by `.dependency-cruiser.cjs`, which runs inside `npm test`; change both together.

## Words

- **Application**: one job the person approved. States: approved, filling, needs_answer, ready, submitting, submitted, interview, closed, skipped, needs_human, failed.
- **Open answer**: a required answer only the person can give. Nothing can be sent while one is open.
- **Agreement**: anything that asks the person to agree, certify or sign. Never ticked by AppAIed, never saved.
- **Sensitive**: legal, salary and personal questions. Answered only from the person's own saved words.
- **Sure**: false means the review shows it in yellow.
- **pressed / maybeSent**: submit was pressed on the site / and it may have gone out. Only the person decides whether to try again.
- **Walk**: going through a form page by page, either to fill it in or to send what was reviewed.

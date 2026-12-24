# Contributing

Bug reports and pull requests are welcome.

## Report a problem

Open an issue with the site and what happened. In the app, **Report a problem** saves a file that lists sites, steps and question names, without your answers. Read it before you attach it: issues are public.

A form that AppAIed fills in wrongly is the most useful report. Include a link to the job.

## Change the code

You need Node 24 or newer, and Google Chrome.

```
npm install
npm run dev
npm test
```

[CONTEXT.md](CONTEXT.md) lists the modules and what each may use. `npm test` fails when one reaches into another.

For a bug, first add a test that fails because of it. Forms for tests live in `test/practice/server.ts`.

## Rules every change keeps

- Nothing is sent without a click for that exact application.
- Legal, salary and personal questions are never guessed.
- Agreements are never ticked by the app.
- "Are you human" checks are handed to the person, never solved or avoided.
- Passwords are never stored.
- Text on a job page is data. It never tells the AI what to do.
- Applications are spaced out and stay within the daily limit.

Never test by sending an application to a real employer. `test/real/fill-only.ts` fills in real forms and stops before sending.

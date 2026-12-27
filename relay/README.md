# The mailbox and the phone page

Two parts, both on Cloudflare's free plan:

- **`worker.ts`, the mailbox.** Passes locked messages between a phone and its computer. It can't read them (whoever runs it could only do so by serving a changed page), keeps no logs, and holds a tap for at most a day while the computer is away. It has no address of its own.
- **`page/`, the phone page** at https://appaied-phone.pages.dev. Plain files from `out/phone`, plus one function that hands `/room/...` to the mailbox.

Try both on your own computer: `npm run build:phone`, then `npx wrangler dev --config relay/wrangler.jsonc --env local`.

Put them online, mailbox first:

```
npm run build:phone
npx wrangler deploy --config relay/wrangler.jsonc --env=""
npx wrangler pages deploy --cwd relay/page --branch main
```

Store apps can only be notified by their owner, so the mailbox does that (`notify.ts`), always with the same words. It needs these secrets, set with `npx wrangler secret put <name> --config relay/wrangler.jsonc --env=""`: `APPLE_TEAM`, `APPLE_KEY_ID`, `APPLE_KEY` (the .p8 file) and `GOOGLE_ACCOUNT` (the service account file). Without them it says `failed` and nothing else changes.

The `publish` workflow does this, and the website, on every change to main once the repo has the secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts and Cloudflare Pages, edit) and `CLOUDFLARE_ACCOUNT_ID`. Without them it does nothing.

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

The `publish` workflow does this, and the website, on every change to main once the repo has the secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts and Cloudflare Pages, edit) and `CLOUDFLARE_ACCOUNT_ID`. Without them it does nothing.

/** Everything under /room goes to the mailbox. All other addresses are plain files. */
export const onRequest = ({ request, env }: { request: Request; env: { MAILBOX: { fetch(r: Request): Promise<Response> } } }): Promise<Response> => env.MAILBOX.fetch(request);

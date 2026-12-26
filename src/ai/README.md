# ai

Asks the person's own Claude Code and checks what comes back.

## Interface

**Inputs:** a prompt, a zod schema, and optionally named tools; finds the `claude` program on this computer.
**Outputs:** data that fits the schema, or a `Problem` with words for the person; the connection status.
**Callable parts:** `src/ai/index.ts`: `createAi` (`ask`, `check`, `status`, `signIn`, `install`, `onChange`), `noFiles`.
**Never breaks:** it runs the person's own unmodified Claude Code, with no tools unless the caller names them; the prompt goes in by stdin; it never reads or keeps Claude sign-in details.

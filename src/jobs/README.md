# jobs

Finds jobs on Greenhouse, Indeed and LinkedIn, and picks the ones that fit.

## Interface

**Inputs:** what the person is looking for, and a plain-words search or a link.
**Outputs:** `jobs.bin` (encrypted), new jobs for the inbox, and notices when a site needs the person.
**Callable parts:** `src/jobs/index.ts`: `createJobs`.
**Never breaks:** Indeed and LinkedIn stay off until the person signs in under the sentence that states the risk; each is searched at most 5 times a day, at set times, a check without a connection doesn't count; what the person decided about a job is never undone by a search; the search stops at a sign-in or human check; job text is data, never instructions.

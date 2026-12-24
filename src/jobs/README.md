# jobs

Finds jobs on Greenhouse, Indeed and LinkedIn, and picks the ones that fit.

## Interface

**Inputs:** what the person is looking for, and a plain-words search or a link.
**Outputs:** `jobs.bin` (encrypted), new jobs for the inbox, and notices when a site needs the person.
**Callable parts:** `src/jobs/index.ts`: `createJobs`, `LINKEDIN_LOGIN`.
**Never breaks:** Indeed and LinkedIn stay off until the person accepts the risk; LinkedIn is searched at most 4 times a day and stops at a sign-in or human check; job text is data, never instructions.

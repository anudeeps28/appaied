# applications

Fills in approved applications one at a time, asks the person what it cannot know, and sends after their click.

## Interface

**Inputs:** approved jobs, and the person's answers, edits and clicks.
**Outputs:** `applications.bin` (encrypted), cover letters as PDF, and pictures of the page being filled in.
**Callable parts:** `src/applications/index.ts`: `createApplications`.
**Never breaks:** after going back to an earlier copy, anything unsent in it asks the person first; nothing is sent without a click on that application; the page is compared with what was reviewed right before submit; a send that may have gone out is never repeated by itself; agreements are never ticked; legal, salary and personal answers only come from the person's own words; written text is always marked for checking.

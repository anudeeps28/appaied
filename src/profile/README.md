# profile

The person's settings, resume and saved answers.

## Interface

**Inputs:** a resume file (PDF or Word), settings, and answers the person gave.
**Outputs:** `profile.bin` (encrypted) and a copy of the resume in `files/`.
**Callable parts:** `src/profile/index.ts`: `createProfile`, `resumeText`, `STARTER_BOARDS`, `sensitivityOf`, `isAgreement`, `coversSensitive`, `declineOption`, `siteOf`, `mayAutomate`.
**Never breaks:** it holds the one list of job sites, and says which may only be used once the person accepted the risk; which questions are legal, salary, personal or an agreement is decided in code, not by the AI; a saved answer only covers a sensitive question about the same thing.

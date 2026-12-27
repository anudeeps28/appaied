# phone

The computer's side: connects phones, does what they ask, keeps them up to date and sends notifications.

## Interface

**Inputs:** the app's current view and one function that runs a call, both given by `src/main.ts`; messages from phones.
**Outputs:** `phones.bin` (encrypted), locked messages to the mailbox, notifications to the phone makers' own services.
**Callable parts:** `src/phone/index.ts`: `createPhones`.
**Never breaks:** a phone can only ask for what `ALLOWED` lists; Submit only sends the exact answers that were on the phone's screen; a message never counts twice; a disconnected phone can do nothing; files, sign-ins and setup stay on the computer.

# link

The locked messages between a phone and the computer, and the connection that carries them. Both sides use it.

## Interface

**Inputs:** a code (43 letters), the mailbox's address, and messages to lock.
**Outputs:** locked bytes to the mailbox; unlocked messages to the caller.
**Callable parts:** `src/link/index.ts`: `newCode`, `isCode`, `newPair`, `asked`, `idOf`, `keysFrom`, `seal`, `unseal`, `fingerprint`, `createLine`, `ALLOWED`, `PHONE_SETTINGS`, `VERSION`, `OLDEST` and the message types.
**Never breaks:** the code itself never goes to the mailbox; a message that was changed, or not written by the other side, can't be unlocked.

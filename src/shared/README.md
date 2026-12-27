# shared

Types and small tools every module uses: the data shapes, encrypted files, the log, and safe error text.

## Interface

**Inputs:** nothing outside plain values and file paths given by the caller.
**Outputs:** the types, encrypted JSON files on disk, and `appaied.log`.
**Callable parts:** `src/shared/index.ts`: all types, `Api`, `openDoc`, `unreadable`, `isUnreadable`, `createLog`, `Problem`, `safeError`.
**Never breaks:** a file is replaced whole or not at all; an unreadable file is set aside, never overwritten, and the earlier copy (at most a day older than the last change) is used; the log never holds answers; it uses no other module.

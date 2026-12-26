# browser

AppAIed's own Chrome: opens pages, reads forms, types answers, and presses submit when told.

## Interface

**Inputs:** web addresses, fields, and values to type.
**Outputs:** the form as it stands, whether a value was taken, and the result of a submit.
**Callable parts:** `src/browser/index.ts`: `createBrowser`, `matchOption`, `samePlace`, and the types `Browser`, `FormSession`, `FormStep`, `Page`.
**Never breaks:** no step waits forever: a page that stops answering is closed, and is never submitted after that; it uses its own Chrome profile, never the person's; `submit` is the only thing that presses a sending button; `rejected` is only returned when nothing went out; it never gets past a human check or a sign-in by itself.

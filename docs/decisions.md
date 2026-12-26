# Why it is built this way

Each of these was decided on purpose. Read the reason before changing one.

1. **The person's own Claude Code, unmodified.** AppAIed starts the `claude` program with a prompt and reads the answer. It never sees a sign-in, needs no server of ours, and costs the person nothing beyond their Claude plan. *Module: ai.*
2. **Nothing is sent without a click for that one application.** Before pressing submit, the page is compared with what the person reviewed. If anything differs, it goes back to them. *Modules: applications, browser.*
3. **A send that may have gone out is never repeated by itself.** `pressed` is saved before the press. After a crash, or after going back to an earlier copy, the person decides. *Module: applications.*
4. **Sensitive questions are found by code, not by the AI.** Legal, salary and personal questions and agreements are recognised in `profile/sensitive.ts`, so a page can't talk the AI out of it. *Modules: profile, applications.*
5. **Its own Chrome, visible, with no way around human checks.** The person's own Chrome profile is never touched. A check or a sign-in is handed to them. *Module: browser.*
6. **One encrypted file for each module, written whole.** The amounts are small, so a database would add more than it solves. Each file is flushed to disk, and there is an earlier copy to go back to. If saving ever gets slow, move old applications to a second file first. *Module: shared.*
7. **The phone is a window, the computer does the work.** Messages are locked on both ends and pass through a mailbox that can't read them. The phone may only ask for what `ALLOWED` lists, checked again on the computer in `phone/gate.ts`. *Modules: phone, link, web, `relay/`.*
8. **The store apps carry the same page as the web.** One set of screens for the computer, the web page and both phone apps. *Modules: ui, web, `mobile/`.*

# AppAIed

Finds jobs, fills in the forms, and sends nothing until you say so. A free, open source desktop app for Mac and Windows.

**[Download](https://appaied.pages.dev/)** · [All versions](https://github.com/anudeeps28/appaied/releases)

You upload a resume and say what work you want. AppAIed looks for jobs, prepares each application in its own Chrome window, and puts it in your inbox. You check the answers and press submit there. It never guesses legal, salary or personal questions: it asks you once and remembers.

## Install

You need a Mac with macOS 13 or newer, or a PC with Windows 10 or 11, [Google Chrome](https://www.google.com/chrome/), and your own paid Claude plan or API key. AppAIed connects to [Claude Code](https://code.claude.com/docs/en/quickstart), and can install it and sign you in during setup.

**Mac**

1. Download the file for your Mac: Apple chip or Intel. The Apple menu, About This Mac, says which you have.
2. Open it and drag AppAIed to Applications.
3. Open AppAIed. macOS asks once whether you want to open an app from the internet. Choose Open.

macOS may ask for your Mac password so AppAIed can use "AppAIed Safe Storage", which holds the key to your saved answers. Choose Always Allow.

The Mac app is signed and checked by Apple.

**Windows**

1. Download `AppAIed-windows.exe` and open it.
2. The Windows version isn't signed, so Windows says it protected your PC. Choose More info, then Run anyway. It asks only the first time.

The Windows version is tested on automated Windows computers, not yet on many people's own PCs. `SHA256SUMS.txt` on the releases page lets you check any download.

**Updates**

From version 0.1.1, AppAIed downloads new versions from this project's releases and installs them when it closes. If you have 0.1.0, download the app again once.

## Where it works

| Site | Finding jobs | Filling in forms |
|---|---|---|
| Greenhouse | Yes | Yes, tried on 10 companies' forms |
| Lever, Ashby | Add the job by its link | Yes, tried on 3 companies' forms |
| LinkedIn | Yes | You sign in once. Not tried on real jobs yet |
| Indeed | Yes | You sign in once. Not tried on real jobs yet |
| Workday and other company sites | Add the job by its link | Often needs you to sign in or pass a check first |

LinkedIn's and Indeed's rules don't allow automation, and they may restrict an account that uses it. Both are off until you sign in to them in the app.

This is an early version. Check every answer before you submit.

## On your phone

In the app, choose **My phone**, then **Connect your phone**, and scan the code with your phone's camera. A web page opens with the same inbox, jobs and applications, and there is nothing to install. You can say yes to jobs, answer questions and submit from anywhere, and get a notification when something needs you.

Your computer still does the work, so leave it on, plugged in, online and with AppAIed open. What you tap while it's off waits for up to a day. First setup, signing in to job sites and "are you human" checks stay on the computer.

Tried on an Android phone. iPhones need iOS 16.4 or later and the page added to the Home Screen for notifications; that hasn't been tried on a real one yet.

## What it does with your data

Your resume, answers and applications stay on your computer. The app's own records are encrypted; the resume and cover letter files are normal files. Claude reads your resume, answers and the job page to prepare answers, through your own Claude account. Job sites get what you submit, and they can see a form being filled in before you submit it.

If you connect a phone, it shows your jobs, applications and answers. The messages pass through a small mailbox at Cloudflare ([relay/](relay/README.md)), locked with a code only your phone and computer have. [More on privacy](https://appaied.pages.dev/privacy).

If something goes wrong, **Report a problem** saves a file that lists sites, steps and question names, not your answers.

## Work on it

```
npm install
npm run dev        # run the app
npm test           # types, module map, then all tests (needs Chrome)
npm run dist:mac   # installer in dist/
```

`node test/real/fill-only.ts gitlab stripe` fills in real Greenhouse forms with a made-up person and stops before sending. It uses your Claude plan.

How the code is laid out: [CONTEXT.md](CONTEXT.md). To change something, read [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). AppAIed is an independent project, not made or endorsed by Anthropic, LinkedIn, Indeed or Greenhouse. Claude is a trademark of Anthropic.

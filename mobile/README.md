# The iPhone and Android apps

Shells made with Capacitor around a copy of the phone page (`src/web`). All screens and rules live there; nothing here knows about jobs.

```
npm run build:store          # builds the page and copies it into both apps
cd mobile/android && ./gradlew assembleDebug
open mobile/ios/App/App.xcodeproj
```

`.github/workflows/mobile.yml` builds both, opens them on a pretend phone and walks through the example mode (`flow.yaml`).

Not in the code, because they belong to the store accounts: signing keys, and for notifications `mobile/android/app/google-services.json` and Apple's push permission. Until those are there, build without `STORE_PUSH=yes`; the apps then don't offer notifications.

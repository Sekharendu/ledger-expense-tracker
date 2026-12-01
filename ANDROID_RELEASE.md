# Android build and device verification

The app targets Expo SDK 58, Android package `com.ledger.expensetracker`, and the `ledger` URL scheme. Supabase sign-in returns to `ledger://auth/callback` in an installed build.

## Prepared build profiles

- `preview`: an internally distributed, installable APK for an Android phone or emulator.
- `production`: an Android App Bundle for a later Play Store release. It increments the remote app version.

`eas.json` defines those profiles. `.easignore` excludes local credentials, server data and backend-only source from the mobile build upload. Server secrets must never be added to an Expo public variable or mobile build configuration.

## Linked Expo project

Verified on 25 November 2026: `@andromeda-666/ledger-finance-tracker`, project ID `59a4ab3a-372c-4f96-9226-2a164ba457e9`. The existing source was linked with EAS init; no new app folder was created. CLI login succeeded. Public build variables, build allowance and signing setup still need verification before the first APK build.

## Account setup before the first cloud build

An Expo account and a linked Expo project are required. Check with `npx eas-cli@latest whoami`, then link/create the intended Ledger project using `npx eas-cli@latest init`. Confirm the owner and project before generating signing credentials or starting a build.

Set these public app variables in the Expo `preview` and `production` environments:

```text
EXPO_PUBLIC_SUPABASE_URL
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
EXPO_PUBLIC_EMAIL_API_URL
```

The API URL is `https://ledger-expense-tracker-sekharendus-projects.vercel.app`. Supabase's redirect allowlist must include `ledger://auth/callback`. The backend must be accessible without Vercel owner authentication for a phone to call it.

No private Supabase key, Google client secret, encryption key or cron secret belongs in the mobile build. They stay in Vercel.

## Build commands

After account/project linkage and environment verification:

```powershell
npx eas-cli@latest build --platform android --profile preview
```

This produces an APK when the cloud build succeeds. Record its build ID, status and artifact URL; source-bundle export alone is not an installable app.

For a separately authorized Play release, the production profile produces an AAB:

```powershell
npx eas-cli@latest build --platform android --profile production
```

Starting a cloud build, producing an artifact, installing it and testing it are separate checklist items. No Play Store submission is performed by these commands.

## Updates without the Play Store

Ledger is shared as an APK from the landing page. Code changes reach installed phones over the air through EAS Update. Native changes need a new APK, and the app tells users about it by reading `version.json`.

### Channels

| Build profile | Channel | Installed as | For |
|---|---|---|---|
| `preview` | `preview` | Ledger Preview (`com.ledger.expensetracker.preview`) | testing on my phone |
| `production-apk` | `production` | Ledger (`com.ledger.expensetracker`) | users, from the landing page |
| `production` | `production` | AAB, kept for a later Play release | none yet |

`app.config.js` gives the preview build its own name and package, so both apps can be installed on one phone. `runtimeVersion` uses the `fingerprint` policy: an update only reaches builds whose native code matches it, so an update can't crash an older APK.

### First, one new build of each

APKs built before this setup don't include `expo-updates`, so they can never receive an update. Make one build of each profile and install both:

```powershell
npm run build:preview
```

```powershell
npm run build:apk
```

### Every code release

1. Run `npm run update:preview -- "What changed"`. It runs typecheck, lint and the tests, then publishes to the preview channel. Reopen Ledger Preview: the first launch downloads the update and the next one shows it.
2. When it looks right, run `npm run update:production -- "What changed"`. Add `--rollout-percentage 20` to send it to a fraction of users first.

Each channel is published separately from the same source. The preview build's different package name gives it a different fingerprint, so `update:republish` from preview would not reach production builds.

**Rollback:** run `npx eas-cli@latest update:rollback`, or republish the previous update group to the same channel. If an update crashes at launch, `expo-updates` falls back to the version built into the APK.

### Native release (new native library, permission, icon or SDK upgrade)

1. Run `npm run build:preview`, install the preview APK and test it.
2. Run `npm run build:apk` and note the build's versionCode. It goes up automatically with each build.
3. Download the APK from the Expo build page and upload it to a GitHub Release as an asset named `ledger.apk`. The landing page links to `https://github.com/Sekharendu/ledger-expense-tracker/releases/latest/download/ledger.apk`, which never changes.
4. In `public/version.json`, set `versionCode` to the new build's number and `url` to the link above, then redeploy Vercel. Installed apps with an older versionCode show "A new version of Ledger is ready" with a Download button.

The app reads `EXPO_PUBLIC_APK_MANIFEST_URL` if it is set, and otherwise `EXPO_PUBLIC_EMAIL_API_URL` + `/version.json`. Preview and development builds never show the prompt.

### Rules that keep users' phones working

- **Back up the signing key.** Run `npx eas-cli@latest credentials`, choose Android, and download the keystore and its passwords into a password manager. An APK signed with a different key can't install over the existing app. When moving to Google Play, give Play this same key.
- **Keep the server compatible with older apps.** Users update at different times. Add new database columns and API fields first, and remove old ones only once no installed version uses them.
- Publish updates only through the npm scripts, which refuse to publish when a check fails.

## Real-device smoke test

- Install the preview APK and launch it.
- Complete Google sign-in in the system browser and verify that the callback reopens Ledger.
- Create a manual expense, close/reopen the app, and verify the expense remains in the same account.
- Sign out and verify another signed-in account cannot see the first account's expenses.
- Deny optional Gmail permission and verify manual tracking remains available.
- Grant Gmail permission with a test account and verify scan/review, duplicate handling and source links.
- Sign out and verify the configured server schedule continues while Gmail is connected.
- Disconnect Gmail and verify future scans stop while existing expenses remain.
- Use Settings → Delete Ledger account, type DELETE, and verify the account and its data are removed.

Current source checks and simulated API tests cannot establish that these device steps pass. Record results only after observing them on an installed build.

## References

- [Expo SDK 58](https://docs.expo.dev/versions/v58.0.0/)
- [Build profiles](https://docs.expo.dev/build/eas-json/)
- [Installable Android APKs](https://docs.expo.dev/build-reference/apk/)

# Store release: Google Play and the Amazon Appstore

One command builds the Android store bundle and submits it to both stores. It
runs on EAS as a workflow; nothing depends on the machine that started it
staying on.

```sh
# Build, then submit to both stores
eas workflow:run .eas/workflows/store-release.yml

# Submit a build that already exists
eas workflow:run .eas/workflows/store-submit.yml -F build_id=<EAS build id>
```

An OTA update never goes through this: `yarn ota` publishes those, and no store
is involved.

## Before a release

1. Set the version name in `package.json` (`"version"`), in the commit the
   build is made from.
2. Run the release from the tree to be built. The workflow builds the project
   directory as it is on this machine, as `eas build` does.

The versionCode needs no attention: the workflow takes the next one.

## What a run does

`store-release.yml`:

| Job | What it does |
| --- | --- |
| Version code | Moves the versionCode EAS holds up by one (`scripts/release/next-version-code.mjs`). |
| Build the store bundle | The `production_tv` build, an `.aab`, exactly as `eas build --profile production_tv` makes it. |
| Submit to both stores | Calls `store-submit.yml` with the new build's id. |

`store-submit.yml`, its two jobs side by side:

| Job | What it does |
| --- | --- |
| Google Play | `eas submit` with the service account key stored on EAS. A full release on the chosen track (default `production`): Google reviews it and publishes it. |
| Amazon Appstore | Downloads the bundle, makes an APK from it (`aab-to-amazon-apk.sh`), and puts it in as the next version through Amazon's App Submission API (`amazon-submit.mjs`): replace the APK, validate, commit. Amazon reviews it and publishes it. |

One job failing does not stop the other. When a run is retried, a store that
already took the build refuses it the second time (a used versionCode), which
is the right answer.

### Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `build_id` | (required, submit only) | The EAS build to submit. |
| `dry_run` | `false` | Rehearse Amazon: upload, validate, then delete the draft so Amazon is as it was. Google Play is skipped (EAS Submit has no rehearsal). |
| `play_track` | `production` | `production`, `beta`, `alpha` or `internal`. |
| `release_notes` | empty | Written to the Amazon listing's release notes, every language. Empty leaves the notes of the last version in place. Google Play's notes are not set by EAS Submit; add them in the Play Console if wanted. |
| `bump_version_code` | `true` (release only) | `false` keeps the versionCode EAS holds, for when it was set by hand. |

Pass them with `-F`, for example
`-F dry_run=true -F release_notes="Fixes the play/pause key on the home banner"`.

## Setup, once

Three things, each of which only the account owner can do. Until all three are
done the matching job fails at its first step and says what is missing.

### 1. Google Play: a service account key on EAS

1. Make a service account and a JSON key for it, enable the Google Play
   Android Developer API, and invite the service account's email in the Play
   Console (**Users and permissions**) with the release permissions. Expo's
   guide has every click: <https://expo.fyi/creating-google-service-account>
2. Give the key to EAS: on expo.dev open the project, **Credentials**, under
   Android the application identifier `com.anonymous.nextjsstreamtvmobile`,
   **Service credentials**, **Add a Google service account key**, upload the
   JSON. (Or `eas credentials --platform android`, **Google Service Account**.)

The key lives on EAS. It is not in the repository and not in `eas.json`.
A newly invited service account is sometimes refused by Google for the first
day; if the first submission says the caller has no permission, try again
later before changing anything.

### 2. Amazon: API access

1. In the Amazon developer console: **My Settings**, **API Access**. Create a
   security profile (any name), then open **App Submission API** on the same
   page, pick that profile and **Attach**.
2. The profile's **Web Settings** tab has its client ID and client secret.
3. The app's ID: **My Apps**, the app, **View**, then **Policies and
   Compliance** under **App Setup** in the sidebar; it is in the **Additional
   information** section at the bottom (it looks like
   `amzn1.devportal.mobileapp…`).

Amazon's own page for this: <https://developer.amazon.com/docs/app-submission-api/auth.html>

### 3. Amazon: the signing key

Amazon's API takes APKs only, so the workflow makes one from the bundle and has
to sign it. It signs with the app's upload key, the one EAS signs the bundle
with:

1. `eas credentials --platform android`, build profile `production_tv`,
   **Keystore: Manage everything needed to build your project**, **Download
   existing keystore**. It saves a `.jks` file (git-ignored) and shows the
   keystore password, key alias and key password.
2. Store all of it, with the Amazon values from step 2:

   ```sh
   scripts/release/store-secrets.sh
   ```

   It creates seven EAS environment variables (production) under the names the
   workflow reads; EAS CLI asks for each value.
3. Delete the downloaded `.jks`.

### Then rehearse

```sh
eas workflow:run .eas/workflows/store-submit.yml -F build_id=<a finished store build> -F dry_run=true
```

The Amazon job's log shows what Amazon holds for the app (its APKs and
versionCodes, the devices it is offered to, the release notes), uploads the new
APK into a draft, has Amazon validate it, and deletes the draft. Nothing is
submitted.

## What Amazon gets

The same code as Google Play: the APK is cut from the build's own bundle with
Google's bundletool, nothing is compiled again. Two differences from uploading
the bundle in Amazon's console:

- **One APK for every device.** From a bundle, Amazon makes a smaller APK per
  device type. Through the API every device gets the one APK, with both ARM
  libraries in it: 71 MB for 1.1.1, where one device's own slice of the bundle
  works out at roughly 50 to 56 MB.
- **No x86 libraries.** They are left out (47 MB): Fire TV and Fire tablets are
  ARM. `AMAZON_APK_ABIS` on the Amazon job changes the list.

## Rules the workflow keeps

- **`eas.json`, the `scripts` block of `package.json` and `.gitignore` are not
  touched.** The runtime version is a fingerprint of them (among other files).
  Change one and the next OTA carries a runtime version no installed build has:
  it publishes and reaches nobody. That is why the Play track is written into
  the runner's copy of `eas.json` just before `eas submit`
  (`write-play-submit-profile.mjs`) and the versionCode is moved by a script,
  where a submit profile and `"autoIncrement": true` in `eas.json` would be the
  plain way. Both scripts say how to retire them.
- **Amazon: one upcoming version at a time, and never someone else's.** If the
  console already shows an upcoming version, the Amazon job stops without
  changing it. If the job fails after starting a draft, it deletes that draft.
- **Secrets stay on EAS.** The jobs read them from the project's production
  environment variables and the project's credentials.

## Not proven yet

Written and tested without store credentials. One rehearsal has run on EAS
(2026-12-29, build 1.1.1 (45), `dry_run=true`, no secrets stored yet): Google
Play was skipped as it should be, and the Amazon job checked out the project,
downloaded the bundle, found every tool it needs on EAS's machine and stopped
at the missing signing key. Still to be seen on the first runs with the
credentials in place:

- Everything after that point on EAS: signing with the real key, the upload to
  Amazon, the Google Play job, the build-and-submit workflow as a whole.
- Amazon's real answers. The Amazon script is tested against a stand-in built
  from Amazon's published endpoint list (`node --test
  scripts/release/amazon-submit.test.mjs`).
- **Whether Amazon lets the API replace a version that was uploaded as a
  bundle.** The API lists a version's APKs and replaces one. If the live
  version went up as an `.aab` and Amazon lists no APK for it, the job stops
  and says so; the next version then has to be uploaded to the console as an
  APK once (the rehearsal's APK is the one to use), after which the API can
  take over.
- The versionCode step. It makes the two requests EAS CLI makes for
  `autoIncrement`; they are not a documented API. If it fails, set the number
  with `eas build:version:set -p android -e production_tv` and run with
  `-F bump_version_code=false`.

## Files

| File | |
| --- | --- |
| `.eas/workflows/store-release.yml` | version code, build, submit |
| `.eas/workflows/store-submit.yml` | both stores for one build |
| `scripts/release/next-version-code.mjs` | the versionCode step |
| `scripts/release/write-play-submit-profile.mjs` | the Play track, on the runner only |
| `scripts/release/aab-to-amazon-apk.sh` | bundle to signed APK |
| `scripts/release/amazon-submit.mjs` | Amazon's App Submission API |
| `scripts/release/amazon-submit.test.mjs` | its tests |
| `scripts/release/store-secrets.sh` | stores the Amazon and signing values on EAS |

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
| Google Play | `eas submit` with the service account key stored on EAS. A full release on the chosen track. The default is `beta`, the Play Console's **Open testing**: Google reviews it and gives it to the testers. Moving it on to production is done in the Play Console. |
| Amazon Appstore | Downloads the bundle, makes an APK from it (`aab-to-amazon-apk.sh`), and puts it in as the next version through Amazon's App Submission API (`amazon-submit.mjs`): replace the APK, validate, commit. Amazon reviews it and publishes it. |

One job failing does not stop the other. When a run is retried, a store that
already took the build refuses it the second time (a used versionCode), which
is the right answer.

The run's page on expo.dev shows every job and its log. From the command line,
`eas workflow:view <run id>` lists the three jobs of `store-release.yml` only.
The Google Play and Amazon jobs belong to the called workflow: they are not
listed, and `eas workflow:logs` answers "No logs found" for them (EAS CLI 18.4
and 28.5, 2027-01-01).

### Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `build_id` | (required, submit only) | The EAS build to submit. |
| `dry_run` | `false` | Rehearse Amazon: upload, validate, then delete the draft so Amazon is as it was. Google Play is skipped (EAS Submit has no rehearsal). |
| `play_track` | `beta` | The Play track, by the names Google's API uses: `beta` is **Open testing**, `alpha` **Closed testing**, `internal` **Internal testing**, `production` production. |
| `release_notes` | empty | Needed for a real run. Amazon starts every new version with no release notes and refuses to validate one without them; these are written to every language of the Amazon listing. A dry run given none writes a placeholder into the draft it deletes. Google Play's notes are not set by EAS Submit; add them in the Play Console if wanted. |
| `bump_version_code` | `true` (release only) | `false` keeps the versionCode EAS holds, for when it was set by hand. |

Pass them with `-F`, for example
`-F dry_run=true -F release_notes="Fixes the play/pause key on the home banner"`.

## Setup, once

Three things, each of which only the account owner can do. Until all three are
done the matching job fails at its first step and says what is missing.

All three were done for this project on 2026-12-29. The steps stay here for a
key that is replaced or an account that changes.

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
  The one draft it leaves on purpose is the first APK version's (below).
- **Secrets stay on EAS.** The jobs read them from the project's production
  environment variables and the project's credentials.

## What the rehearsals showed (2026-12-29)

With the credentials stored, build 1.1.1 (45) was rehearsed against Amazon's
real API five times. Each run opened a draft and deleted it; the rehearsals
submitted nothing to either store.

- **Signing on EAS works.** The APK made on EAS's machine carries the same
  signer as the bundle.
- **Amazon's token, draft, file list, device targeting and release notes all
  answer as the script expects.**
- **A new draft has no release notes**, and validation refuses it without them.
  Hence `release_notes` on every real run.
- **The live Amazon version is an app bundle, and the API cannot take over from
  one.** Amazon lists the bundle as the version's one file and refuses to
  replace it (`error_invalid_asset_id`). Taking the bundle out of the draft and
  uploading the APK does work, and the APK is offered to exactly the devices the
  bundle was. Validation then has one objection left:
  `error_apk_drm_value_missing`. The DRM choice ("Allow Amazon to apply DRM?")
  belongs to the file, a newly uploaded file has none, and the API has no
  published call that sets it: Amazon's pages name an `apkInjectionChoice`
  resource and the API description defines its fields, but 41 likely addresses
  for it were all refused as unknown.

So **one version needs a visit to the console**: see the next section.

## Amazon: the first version that goes up as an APK

The app is past this stage: 1.1.1 (45) went live on Amazon as an APK on
2026-12-30, and the next run submitted by itself (the first whole run, below).
The section stays for a live file that is an app bundle again, which happens
if a version is uploaded as a bundle in the console.

While the live Amazon version is an app bundle, a real run cannot submit to
Amazon. It does everything else and stops:

1. Amazon refuses the replace. The job takes the bundle out of the draft and
   uploads the APK as a new file.
2. It checks that the APK is offered to the devices the bundle was, and sets
   any that differ. If one cannot be set, it deletes the draft and fails.
3. It writes the release notes and has Amazon validate. The one objection it
   accepts is the missing DRM choice; anything else deletes the draft and
   fails.
4. It **leaves the draft**, prints `NOT SUBMITTED` with what is left to do, and
   the job ends as failed so that it cannot be read as a submission.

Then, in the Amazon developer console: open the app's upcoming version, answer
**Allow Amazon to apply DRM?** under App File(s), and press **Submit for
Review**. The console allows both on a draft the API made: 1.1.1 (45) was
finished this way (next section).

Once that version is live, the live file is an APK. A replace keeps its DRM
choice, so later runs submit by themselves: 1.2.0 (46) did. Amazon's
documentation says a replace keeps the device targeting too; the job prints
the targeting after a replace. Until the version is live, Amazon still holds
the bundle as the live file. A dry run in the bundle state does steps 1 to 3
and deletes the draft.

## The first real run (2026-12-29)

Build 1.1.1 (45) was submitted with
`-F play_track=beta -F release_notes="…"` (five lines of notes).

- **Google Play: submitted by the job, on its first run.** Google accepted the
  service account, and the build went up as a full release on Open testing
  (the log reads `Release track: beta`, `Release status: COMPLETED`).
- **Amazon: the job prepared the draft and stopped, as the section above
  describes.** The bundle came out, the APK went in with the bundle's devices,
  Amazon held the release notes as sent, and the missing DRM choice was
  validation's one objection. The draft was then finished in the console (the
  DRM question answered, Submit for Review pressed) and went to Amazon's
  review.
- **The run shows as failed**, because the Amazon job ends that way when it
  leaves a draft. For this one version that is the expected result.

## The first whole run (2027-01-01)

`store-release.yml` was run for 1.2.0 from `main` (`1c3f559`), with release
notes, on the `beta` track. All three jobs succeeded, 27 minutes from start to
finish, and the run needed nothing done in either console.

- **Version code: moved by the job**, from 45 to 46.
- **Build: the `production_tv` bundle**, 1.2.0 (46), in about 24 minutes.
- **Google Play: submitted by the job** to Open testing. EAS Submit reported
  success.
- **Amazon: submitted by the job.** The live file was the APK of 1.1.1 (45),
  so this was the first replace on a live APK and the first commit. Afterwards
  the console showed the version as **App Submission Under Review**, with
  `app.apk`, version code 46, and **Allow Amazon to apply DRM?** still **No**:
  the replace kept the DRM choice.

Not looked at: the Amazon job's own log, and with it the device targeting the
job prints after a replace. What is known of that job comes from its success
and from the console.

## Not proven yet

- Device targeting after a replace. Amazon's documentation says it is kept;
  the log that shows it was not read for 1.2.0 (46).
- The Amazon script's other paths are tested against a stand-in built from
  Amazon's published endpoint list and corrected to what the rehearsals showed
  (`node --test scripts/release/amazon-submit.test.mjs`).
- The versionCode step worked for 1.2.0 (46), but it can stop working: it
  makes the two requests EAS CLI makes for `autoIncrement`, and they are not a
  documented API. If it fails, set the number with
  `eas build:version:set -p android -e production_tv` and run with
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

#!/usr/bin/env node
/**
 * Writes the Google Play track into eas.json ON THE WORKFLOW RUNNER, just before
 * `eas submit` reads it. Never run it in a working tree.
 *
 * `eas submit` takes the track and release status from the submit profile in
 * eas.json and from nowhere else: it has no flags for them. The committed
 * profile is empty (`"submit": { "production": {} }`), which means the internal
 * testing track. Filling it in in the repository is the plain way to do this,
 * and it is not open to us: eas.json is one of the files the runtime version is
 * a fingerprint of, so changing it by one byte gives the next OTA a runtime
 * version that no installed build has. The runner's copy of the project is
 * thrown away after the job, so changing it there costs nothing.
 *
 * If eas.json ever stops being a fingerprint source (fingerprint.config.js can
 * ignore it, at a moment when the runtime version moves anyway), put the
 * profile in eas.json, use the workflow's own `type: submit` job, and delete
 * this file.
 *
 * Environment:
 *   PLAY_TRACK           production | beta | alpha | internal   (default beta)
 *                        beta is the Play Console's Open testing, alpha its Closed
 *                        testing, internal its Internal testing
 *   PLAY_RELEASE_STATUS  completed | draft                      (default completed)
 */
import { readFileSync, writeFileSync } from "node:fs";

const TRACKS = ["production", "beta", "alpha", "internal"];
const STATUSES = ["completed", "draft"];

if (!process.env.CI) {
  console.error(
    "write-play-submit-profile: refusing to change eas.json outside CI. eas.json is a fingerprint source: an edit here would move the runtime version.",
  );
  process.exit(1);
}

const track = process.env.PLAY_TRACK || "beta";
const releaseStatus = process.env.PLAY_RELEASE_STATUS || "completed";
if (!TRACKS.includes(track)) {
  console.error(
    `write-play-submit-profile: PLAY_TRACK "${track}" is not one of ${TRACKS.join(", ")}`,
  );
  process.exit(1);
}
if (!STATUSES.includes(releaseStatus)) {
  console.error(
    `write-play-submit-profile: PLAY_RELEASE_STATUS "${releaseStatus}" is not one of ${STATUSES.join(", ")}`,
  );
  process.exit(1);
}

const eas = JSON.parse(readFileSync("eas.json", "utf8"));
eas.submit = {
  ...eas.submit,
  production: {
    ...eas.submit?.production,
    android: { ...eas.submit?.production?.android, track, releaseStatus },
  },
};
writeFileSync("eas.json", `${JSON.stringify(eas, null, 2)}\n`);
console.log(`Google Play: track ${track}, release status ${releaseStatus}`);

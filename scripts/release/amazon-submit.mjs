#!/usr/bin/env node
/**
 * Puts an APK into the Amazon Appstore as the app's next version and submits it.
 *
 *   node scripts/release/amazon-submit.mjs --apk <file.apk> [--dry-run] [--notes "<text>"]
 *
 * Amazon's App Submission API works on an "edit": a draft of the next version,
 * started as a copy of the live one. This script opens an edit, replaces the APK
 * in it (a replace keeps the APK's device targeting and its DRM choice), sets
 * the release notes, has Amazon validate the edit, and commits it. Committing is
 * the submission: Amazon reviews the version and publishes it.
 *
 * Release notes are needed for every version: an edit starts with none, and
 * Amazon's validation refuses a version without them.
 *
 * A dry run does everything except the commit, then deletes the edit, which
 * leaves the app as it was. Without notes of its own it writes a placeholder.
 *
 * Two rules it keeps:
 *  - It never changes an edit it did not open. An upcoming version started in
 *    the developer console stops the run.
 *  - An edit it opened does not outlive a failed run: Amazon allows one open
 *    edit per app, so a leftover would block the next run.
 *
 * The API takes APKs only, not app bundles, and the app's first version has to
 * have been published from the console.
 *
 * A live version that was uploaded as a bundle (rehearsed 2026-12-29): Amazon
 * refuses to replace that file (error_invalid_asset_id). The script then takes
 * the bundle out of the edit, uploads the APK as a new file and sees that it is
 * offered to the devices the bundle was. A new file has no DRM choice, and the
 * API has no call that sets one, so that edit cannot be submitted from here:
 * the script leaves it as a draft, says so and exits 1, and the DRM choice and
 * "Submit for Review" are done in the developer console. Once a version is live
 * as an APK, a replace keeps its DRM choice and none of this happens again.
 *
 * Reference: https://developer.amazon.com/docs/app-submission-api/overview.html
 * Endpoints: https://amzndevresources.com/appsubapi/swagger-en/index.html
 *
 * Environment:
 *   AMAZON_CLIENT_ID, AMAZON_CLIENT_SECRET  the security profile linked to the API
 *   AMAZON_APP_ID                           the app's id in the developer console
 *   DRY_RUN=true, RELEASE_NOTES, AMAZON_APK_ID   the same as the flags
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const API_BASE = "https://developer.amazon.com/api/appstore";
const TOKEN_URL = "https://api.amazon.com/auth/o2/token";
const APK_CONTENT_TYPE = "application/vnd.android.package-archive";
// Above this size Amazon wants its separate large-file upload, which this
// script does not do.
const MAX_APK_BYTES = 300 * 1024 * 1024;
// How long a connection may sit silent. Amazon answers an upload only after it
// has taken the file in.
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
// What a dry run writes when it was given no release notes. It goes with the
// edit when the dry run deletes it.
const REHEARSAL_NOTES = "Rehearsal only. This draft is deleted.";

/** One HTTP request. Resolves for every status; rejects only when no answer came. */
function send({ method, url, headers = {}, body, file }) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === "http:" ? http : https;
    const allHeaders = { ...headers };
    if (file) allHeaders["Content-Length"] = statSync(file).size;
    else if (body != null)
      allHeaders["Content-Length"] = Buffer.byteLength(body);

    const request = transport.request(
      target,
      { method, headers: allHeaders },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            headers: response.headers,
            text: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.on("error", reject);
    request.setTimeout(IDLE_TIMEOUT_MS, () =>
      request.destroy(
        new Error(
          `${target.host} was silent for ${IDLE_TIMEOUT_MS / 60000} minutes`,
        ),
      ),
    );
    if (file) {
      createReadStream(file)
        .on("error", (error) => request.destroy(error))
        .pipe(request);
    } else {
      request.end(body ?? undefined);
    }
  });
}

function parseJson(text) {
  if (!text || !text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Where the devices `got` is offered to differ from `wanted` (two answers of
 * the targeting call). A device only `got` lists is not a difference.
 */
export function targetingDifferences(wanted, got) {
  const differences = [];
  for (const group of ["amazonDevices", "nonAmazonDevices"]) {
    const now = new Map(
      (got?.[group] ?? []).map((device) => [device.id, device]),
    );
    for (const device of wanted?.[group] ?? []) {
      const status = now.get(device.id)?.status ?? "not listed";
      if (status !== device.status)
        differences.push(`${device.name}: was ${device.status}, is ${status}`);
    }
  }
  if (
    wanted?.otherAndroidDevices !== undefined &&
    wanted.otherAndroidDevices !== got?.otherAndroidDevices
  ) {
    differences.push(
      `other Android devices: was ${wanted.otherAndroidDevices}, is ${got?.otherAndroidDevices}`,
    );
  }
  return differences;
}

/** `got` with every device's choice set to the one `wanted` has for it. */
function withChoicesOf(wanted, got) {
  const result = structuredClone(got ?? {});
  for (const group of ["amazonDevices", "nonAmazonDevices"]) {
    const choice = new Map(
      (wanted?.[group] ?? []).map((device) => [device.id, device.status]),
    );
    for (const device of result[group] ?? []) {
      if (choice.has(device.id)) device.status = choice.get(device.id);
    }
  }
  if (wanted?.otherAndroidDevices !== undefined)
    result.otherAndroidDevices = wanted.otherAndroidDevices;
  return result;
}

class AmazonError extends Error {
  constructor(what, response) {
    super(
      `${what} answered ${response.status}: ${response.text.slice(0, 2000) || "(no body)"}`,
    );
    this.status = response.status;
    /** Amazon's own names for what is wrong, e.g. error_invalid_asset_id. */
    this.codes = (parseJson(response.text)?.errors ?? [])
      .map((error) => error?.errorCode)
      .filter(Boolean);
  }
}

async function fetchToken({ tokenUrl, clientId, clientSecret }) {
  const response = await send({
    method: "POST",
    url: tokenUrl,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      scope: "appstore::apps:readwrite",
    }).toString(),
  });
  const token = parseJson(response.text)?.access_token;
  if (response.status !== 200 || !token) {
    const reason =
      parseJson(response.text)?.error_description ??
      parseJson(response.text)?.error;
    throw new Error(
      `Amazon did not give an access token (${response.status}${reason ? `, ${reason}` : ""}). ` +
        "Check AMAZON_CLIENT_ID and AMAZON_CLIENT_SECRET, and that the security profile is attached to the App Submission API.",
    );
  }
  return token;
}

/**
 * @param {object} options
 * @param {string} options.apkPath
 * @param {string} options.appId
 * @param {string} options.clientId
 * @param {string} options.clientSecret
 * @param {boolean} [options.dryRun]
 * @param {string} [options.notes] release notes for every language the listing has; needed unless dryRun
 * @param {number} [options.versionCode] the APK's versionCode, to refuse one Amazon already has
 * @param {string} [options.apkId] which APK to replace when the app has more than one
 * @param {string} [options.apiBase]
 * @param {string} [options.tokenUrl]
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{ editId: string, committed: boolean, status?: string, needsConsole?: boolean }>}
 *   `needsConsole`: the edit is complete except for the DRM choice, which only the console sets.
 *   In a real run the edit is then left as a draft; in a dry run it is deleted like any other.
 */
export async function submitToAmazon({
  apkPath,
  appId,
  clientId,
  clientSecret,
  dryRun = false,
  notes,
  versionCode,
  apkId,
  apiBase = API_BASE,
  tokenUrl = TOKEN_URL,
  log = (line) => console.log(line),
}) {
  if (!existsSync(apkPath)) throw new Error(`No APK at ${apkPath}`);
  const apkBytes = statSync(apkPath).size;
  if (apkBytes > MAX_APK_BYTES) {
    throw new Error(
      `${basename(apkPath)} is ${(apkBytes / 1048576).toFixed(0)} MB. Over 300 MB Amazon wants its large-file upload, which this script does not do.`,
    );
  }

  if (!notes && !dryRun) {
    throw new Error(
      "Amazon wants release notes on every version, and none were given. " +
        "Pass them as the workflow's release_notes input (RELEASE_NOTES, or --notes).",
    );
  }

  const token = await fetchToken({ tokenUrl, clientId, clientSecret });
  const appUrl = `${apiBase}/v1/applications/${encodeURIComponent(appId)}`;

  /** A call on this app. Throws unless the status is one of `ok`. */
  async function call(
    method,
    path,
    { headers = {}, json, file, ok = [200] } = {},
  ) {
    const response = await send({
      method,
      url: `${appUrl}${path}`,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : undefined,
      file,
    });
    if (!ok.includes(response.status))
      throw new AmazonError(`${method} ${path}`, response);
    return {
      status: response.status,
      etag: response.headers.etag,
      json: parseJson(response.text),
    };
  }

  /**
   * For a live file that is an app bundle, which Amazon will not replace: takes
   * it out of the edit, uploads the APK as a new file and sees that the APK is
   * offered to the devices the bundle was. Returns the new file's id.
   */
  async function putApkInPlaceOfBundle(edit, bundle, upload) {
    const wanted = (await call("GET", `${edit}/apks/${bundle.id}/targeting`))
      .json;
    const current = await call("GET", `${edit}/apks/${bundle.id}`);
    await call("DELETE", `${edit}/apks/${bundle.id}`, {
      headers: { "If-Match": current.etag },
      ok: [204, 200],
    });
    const uploaded = await call("POST", `${edit}/apks/upload`, upload);
    const apkId =
      uploaded.json?.id ??
      ((await call("GET", `${edit}/apks`)).json ?? [])[0]?.id;
    if (!apkId)
      throw new Error("Amazon took the APK and lists no file for it.");
    log(
      `amazon: uploaded the APK as a new file (versionCode ${uploaded.json?.versionCode ?? "not reported"})`,
    );

    let now = await call("GET", `${edit}/apks/${apkId}/targeting`);
    let differences = targetingDifferences(wanted, now.json);
    if (differences.length > 0) {
      log(
        `amazon: the new file's devices differ from the bundle's (${differences.join("; ")}). Setting them to the bundle's.`,
      );
      await call("PUT", `${edit}/apks/${apkId}/targeting`, {
        headers: { "If-Match": now.etag },
        json: withChoicesOf(wanted, now.json),
      });
      now = await call("GET", `${edit}/apks/${apkId}/targeting`);
      differences = targetingDifferences(wanted, now.json);
      if (differences.length > 0) {
        throw new Error(
          `The APK cannot be offered to the devices the bundle was: ${differences.join("; ")}.`,
        );
      }
    }
    log("amazon: the APK is offered to the same devices as the bundle was");
    return apkId;
  }

  log(
    `amazon: ${dryRun ? "DRY RUN, nothing will be submitted. " : ""}APK ${basename(apkPath)}, ${(apkBytes / 1048576).toFixed(1)} MB`,
  );

  if (!notes) {
    log(
      "amazon: no release notes were given. The dry run writes a placeholder, which goes when the edit is deleted.",
    );
  }

  // An edit already there was started by someone else, in the console or by a
  // run that is still going. Amazon's own advice is not to work on one edit
  // from both sides.
  const open = (await call("GET", "/edits")).json;
  if (open?.id) {
    throw new Error(
      `Amazon already holds an upcoming version of this app (edit ${open.id}, status ${open.status ?? "unknown"}). ` +
        "This script does not change a version it did not start. Submit or discard it in the developer console, then run again.",
    );
  }

  const created = await call("POST", "/edits", { ok: [200, 412] });
  if (created.status === 412) {
    throw new Error(
      "Amazon refused to start a new version (412). That is its answer while a version is pending or in review; try again once that one is live.",
    );
  }
  if (!created.json?.id) {
    throw new Error("Amazon started a new version but gave it no id.");
  }
  const editId = created.json.id;
  const edit = `/edits/${editId}`;
  log(`amazon: opened edit ${editId}`);

  // Set when the commit was sent and no answer came back: the version may or
  // may not be submitted, and only Amazon knows.
  let commitUnanswered = false;
  const deleteEdit = async () => {
    const current = await call("GET", edit);
    await call("DELETE", edit, {
      headers: { "If-Match": current.etag },
      ok: [204, 200],
    });
  };

  try {
    const apks = (await call("GET", `${edit}/apks`)).json ?? [];
    for (const apk of apks) {
      log(
        `amazon: the live version has APK ${apk.id} "${apk.name ?? ""}", versionCode ${apk.versionCode}`,
      );
    }
    if (apks.length === 0) {
      const published = await call("GET", `${edit}/binaries/published`).catch(
        () => null,
      );
      const names = (published?.json?.binaries ?? [])
        .map((binary) => binary.displayName)
        .join(", ");
      throw new Error(
        "The live version has no APK this API can replace" +
          (names ? ` (Amazon lists: ${names})` : "") +
          ". The API does not handle app bundles: if the live version was uploaded as an .aab, " +
          "the next version has to be given to Amazon as an APK in the console once, and the API can take over from there.",
      );
    }
    const target = apkId
      ? apks.find((apk) => apk.id === apkId)
      : apks.length === 1
        ? apks[0]
        : null;
    if (!target) {
      throw new Error(
        apkId
          ? `AMAZON_APK_ID ${apkId} is not one of the app's APKs (${apks.map((apk) => apk.id).join(", ")}).`
          : `The app has ${apks.length} APKs. Say which one this file replaces with AMAZON_APK_ID (${apks.map((apk) => apk.id).join(", ")}).`,
      );
    }
    if (versionCode != null && Number(target.versionCode) >= versionCode) {
      throw new Error(
        `Amazon already has versionCode ${target.versionCode}; this APK is ${versionCode}. An update needs a higher one.`,
      );
    }

    const upload = {
      headers: {
        "Content-Type": APK_CONTENT_TYPE,
        fileName: basename(apkPath),
      },
      file: apkPath,
    };
    const before = await call("GET", `${edit}/apks/${target.id}`);
    let liveApkId;
    // Set when the live file was an app bundle and the APK went in as a new
    // file: that file has no DRM choice yet.
    let tookOverFromBundle = false;
    try {
      const replaced = await call("PUT", `${edit}/apks/${target.id}/replace`, {
        ...upload,
        headers: { ...upload.headers, "If-Match": before.etag },
      });
      liveApkId = replaced.json?.id ?? target.id;
      log(
        `amazon: replaced the APK (versionCode ${replaced.json?.versionCode ?? "not reported"})`,
      );
    } catch (error) {
      if (
        !(error instanceof AmazonError) ||
        !error.codes.includes("error_invalid_asset_id")
      )
        throw error;
      log(
        `amazon: Amazon will not replace "${target.name ?? target.id}" (error_invalid_asset_id): the live version was uploaded as an app bundle. ` +
          "Taking it out of the edit and putting the APK in its place.",
      );
      liveApkId = await putApkInPlaceOfBundle(edit, target, upload);
      tookOverFromBundle = true;
    }

    // Where the app is offered now. Read for the log only: a device Amazon no longer
    // offers the app to shows here, with its reason.
    const targeting = await call(
      "GET",
      `${edit}/apks/${liveApkId}/targeting`,
    ).catch(() => null);
    if (targeting?.json) {
      const byStatus = new Map();
      for (const device of targeting.json.amazonDevices ?? []) {
        const names = byStatus.get(device.status) ?? [];
        names.push(
          device.reason?.reason
            ? `${device.name} (${device.reason.reason})`
            : device.name,
        );
        byStatus.set(device.status, names);
      }
      for (const [status, names] of byStatus)
        log(`amazon: devices ${status}: ${names.join(", ")}`);
    }

    const languages = Object.keys(
      (await call("GET", `${edit}/listings`)).json?.listings ?? {},
    );
    // The log says how much went in and whether Amazon's answer holds the same
    // text: notes of several lines cross a workflow input and an environment
    // variable on the way here.
    const sent = notes ?? REHEARSAL_NOTES;
    const sizeOf = (text) =>
      `${text.split("\n").length} line(s), ${text.length} characters`;
    for (const language of languages) {
      const listing = await call("GET", `${edit}/listings/${language}`);
      const written = await call("PUT", `${edit}/listings/${language}`, {
        headers: { "If-Match": listing.etag },
        json: { ...listing.json, recentChanges: sent },
      });
      const held = written.json?.recentChanges;
      log(
        `amazon: release notes set for ${language}: ${sizeOf(sent)}` +
          (typeof held !== "string"
            ? ""
            : held === sent
              ? ", and Amazon holds them as sent"
              : `. Amazon holds them changed: ${sizeOf(held)}`),
      );
    }

    // The one thing validation may say that does not end the run: a file that
    // took a bundle's place has no DRM choice, and only the console sets one.
    let needsConsole = false;
    try {
      await call("POST", `${edit}/validate`);
      log("amazon: Amazon's validation passed");
    } catch (error) {
      const onlyDrm =
        tookOverFromBundle &&
        error instanceof AmazonError &&
        error.codes.length === 1 &&
        error.codes[0] === "error_apk_drm_value_missing";
      if (!onlyDrm) throw error;
      needsConsole = true;
      log(
        "amazon: Amazon's validation has one objection: the new file has no DRM choice (error_apk_drm_value_missing). Only the developer console can set it.",
      );
    }

    if (dryRun) {
      await deleteEdit();
      log(
        needsConsole
          ? "amazon: dry run finished. A real run stops here and leaves the draft for the DRM choice and Submit for Review in the console. The edit is deleted and the app is as it was."
          : "amazon: dry run finished. The edit is deleted and the app is as it was.",
      );
      return {
        editId,
        committed: false,
        ...(needsConsole ? { needsConsole: true } : {}),
      };
    }

    if (needsConsole) {
      log(
        `amazon: NOT SUBMITTED. The new version is waiting as a draft (edit ${editId}). ` +
          'In the Amazon developer console open the app\'s upcoming version, answer "Allow Amazon to apply DRM?" under App File(s), and press Submit for Review. ' +
          "Later versions will not need this.",
      );
      return { editId, committed: false, needsConsole: true };
    }

    const ready = await call("GET", edit);
    const committed = await call("POST", `${edit}/commit`, {
      headers: { "If-Match": ready.etag },
    }).catch((error) => {
      // An answer from Amazon, even a refusal, says where things stand. No
      // answer does not.
      commitUnanswered = !(error instanceof AmazonError);
      throw error;
    });
    log(
      `amazon: submitted. Edit ${editId} is now ${committed.json?.status ?? "committed"}; Amazon publishes it after its review.`,
    );
    return { editId, committed: true, status: committed.json?.status };
  } catch (error) {
    if (commitUnanswered) {
      throw new Error(
        `The submission was sent and Amazon's answer never arrived (${error.message}). ` +
          `Edit ${editId} is left alone: look at the app in the developer console to see whether the new version is in review.`,
      );
    }
    // Nothing was submitted. Take the edit away so the next run can start.
    await deleteEdit().then(
      () =>
        log(
          `amazon: failed before submitting; edit ${editId} is deleted and the app is as it was.`,
        ),
      (cleanupError) =>
        log(
          `amazon: failed before submitting, and edit ${editId} could not be deleted (${cleanupError.message}). Discard the upcoming version in the developer console before the next run.`,
        ),
    );
    throw error;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      apk: { type: "string" },
      "dry-run": { type: "boolean" },
      notes: { type: "string" },
      "version-code": { type: "string" },
      "apk-id": { type: "string" },
    },
  });
  if (!values.apk)
    throw new Error(
      "usage: amazon-submit.mjs --apk <file.apk> [--dry-run] [--notes <text>]",
    );

  const missing = [
    "AMAZON_CLIENT_ID",
    "AMAZON_CLIENT_SECRET",
    "AMAZON_APP_ID",
  ].filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(", ")}. They are EAS environment variables of the production environment; see docs/store-release.md.`,
    );
  }

  // The APK's own facts, written beside it by aab-to-amazon-apk.sh.
  const metaPath = `${values.apk}.meta.json`;
  const meta = existsSync(metaPath)
    ? JSON.parse(readFileSync(metaPath, "utf8"))
    : {};
  const versionCode = Number(values["version-code"] ?? meta.versionCode);

  const dryRun = values["dry-run"] || process.env.DRY_RUN === "true";
  const result = await submitToAmazon({
    apkPath: values.apk,
    appId: process.env.AMAZON_APP_ID,
    clientId: process.env.AMAZON_CLIENT_ID,
    clientSecret: process.env.AMAZON_CLIENT_SECRET,
    dryRun,
    notes:
      (values.notes ?? process.env.RELEASE_NOTES ?? "").trim() || undefined,
    versionCode:
      Number.isFinite(versionCode) && versionCode > 0 ? versionCode : undefined,
    apkId: values["apk-id"] ?? (process.env.AMAZON_APK_ID || undefined),
    apiBase: process.env.AMAZON_API_BASE || undefined,
    tokenUrl: process.env.AMAZON_TOKEN_URL || undefined,
  });
  if (result.needsConsole && !dryRun) {
    // The version is not submitted, so the job must not read as a submission.
    console.error(
      "amazon: one step is left for you in the developer console (see the line above). Exiting 1: nothing is submitted yet.",
    );
    process.exit(1);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(`amazon: ${error.message}`);
    process.exit(1);
  });
}

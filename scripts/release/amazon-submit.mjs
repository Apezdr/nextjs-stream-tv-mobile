#!/usr/bin/env node
/**
 * Puts an APK into the Amazon Appstore as the app's next version and submits it.
 *
 *   node scripts/release/amazon-submit.mjs --apk <file.apk> [--dry-run] [--notes "<text>"]
 *
 * Amazon's App Submission API works on an "edit": a draft of the next version,
 * started as a copy of the live one. This script opens an edit, replaces the APK
 * in it (a replace keeps the APK's device targeting), sets the release notes if
 * it was given any, has Amazon validate the edit, and commits it. Committing is
 * the submission: Amazon reviews the version and publishes it.
 *
 * A dry run does everything except the commit, then deletes the edit, which
 * leaves the app as it was.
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

class AmazonError extends Error {
  constructor(what, response) {
    super(
      `${what} answered ${response.status}: ${response.text.slice(0, 2000) || "(no body)"}`,
    );
    this.status = response.status;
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
 * @param {string} [options.notes] release notes for every language the listing has
 * @param {number} [options.versionCode] the APK's versionCode, to refuse one Amazon already has
 * @param {string} [options.apkId] which APK to replace when the app has more than one
 * @param {string} [options.apiBase]
 * @param {string} [options.tokenUrl]
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{ editId: string, committed: boolean, status?: string }>}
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

  log(
    `amazon: ${dryRun ? "DRY RUN, nothing will be submitted. " : ""}APK ${basename(apkPath)}, ${(apkBytes / 1048576).toFixed(1)} MB`,
  );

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

    const before = await call("GET", `${edit}/apks/${target.id}`);
    const replaced = await call("PUT", `${edit}/apks/${target.id}/replace`, {
      headers: {
        "Content-Type": APK_CONTENT_TYPE,
        "If-Match": before.etag,
        fileName: basename(apkPath),
      },
      file: apkPath,
    });
    const liveApkId = replaced.json?.id ?? target.id;
    log(
      `amazon: replaced the APK (versionCode ${replaced.json?.versionCode ?? "not reported"})`,
    );

    // What the replace kept. Read for the log only: a device Amazon no longer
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
    for (const language of languages) {
      const listing = await call("GET", `${edit}/listings/${language}`);
      if (notes) {
        await call("PUT", `${edit}/listings/${language}`, {
          headers: { "If-Match": listing.etag },
          json: { ...listing.json, recentChanges: notes },
        });
        log(`amazon: release notes set for ${language}`);
      } else {
        const kept = (listing.json?.recentChanges ?? "")
          .replace(/\s+/g, " ")
          .trim();
        log(
          `amazon: release notes for ${language} left as they are: ${kept ? `"${kept.slice(0, 120)}"` : "(none)"}`,
        );
      }
    }

    await call("POST", `${edit}/validate`);
    log("amazon: Amazon's validation passed");

    if (dryRun) {
      await deleteEdit();
      log(
        "amazon: dry run finished. The edit is deleted and the app is as it was.",
      );
      return { editId, committed: false };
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

  await submitToAmazon({
    apkPath: values.apk,
    appId: process.env.AMAZON_APP_ID,
    clientId: process.env.AMAZON_CLIENT_ID,
    clientSecret: process.env.AMAZON_CLIENT_SECRET,
    dryRun: values["dry-run"] || process.env.DRY_RUN === "true",
    notes:
      (values.notes ?? process.env.RELEASE_NOTES ?? "").trim() || undefined,
    versionCode:
      Number.isFinite(versionCode) && versionCode > 0 ? versionCode : undefined,
    apkId: values["apk-id"] ?? (process.env.AMAZON_APK_ID || undefined),
    apiBase: process.env.AMAZON_API_BASE || undefined,
    tokenUrl: process.env.AMAZON_TOKEN_URL || undefined,
  });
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

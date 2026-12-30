/**
 * amazon-submit.mjs against a stand-in for Amazon's App Submission API.
 *
 *   node --test scripts/release/amazon-submit.test.mjs
 *
 * The stand-in follows Amazon's published endpoint list, and answers as the
 * real service did in the rehearsals of 2026-12-29 where those showed more (a
 * live file that is an app bundle, a new file's missing DRM choice, an edit's
 * empty release notes). It checks what the real service checks (the bearer
 * token, If-Match on every change) and records every request, so each test can
 * say exactly what was and was not sent.
 *
 * AMAZON_TEST_APK=<file> sends that file in place of the few bytes used by
 * default, to see a real APK's size go through.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

import { submitToAmazon, targetingDifferences } from "./amazon-submit.mjs";

const APP = "amzn1.devportal.mobileapp.test";
const SCRIPT = fileURLToPath(new URL("./amazon-submit.mjs", import.meta.url));

/** What the stand-in holds. Each test starts from a fresh copy. */
let state;
let server;
let base;
let apkPath;
let APK_BYTES;

function freshState(overrides = {}) {
  return {
    requests: [],
    openEdit: null, // { id, status } when one exists
    committed: false,
    deleted: false,
    createStatus: 200,
    validateStatus: 200,
    apks: [{ id: "apk-1", name: "app.apk", versionCode: 44 }],
    listings: {
      "en-US": {
        language: "en-US",
        title: "Stream TV",
        // A new edit starts with no release notes (seen on Amazon, 2026-12-29).
        recentChanges: "",
      },
    },
    uploaded: null,
    // Device choices by file id; a file without an entry gets DEVICES.
    targeting: {},
    etag: 0,
    ...overrides,
  };
}

const DEVICES = {
  amazonDevices: [
    { id: "d1", name: "Fire TV Stick 4K", status: "TARGETING", reason: {} },
    { id: "d2", name: "Fire HD 10", status: "TARGETING", reason: {} },
    { id: "d3", name: "Windows 11", status: "NOT_TARGETING", reason: {} },
  ],
  nonAmazonDevices: [],
  otherAndroidDevices: "NOT_TARGETING",
};

function handle(request, body, respond) {
  const url = new URL(request.url, "http://stand-in");
  const record = {
    method: request.method,
    path: url.pathname,
    headers: request.headers,
    body,
  };
  state.requests.push(record);

  if (request.method === "POST" && url.pathname === "/token") {
    const form = new URLSearchParams(body.toString());
    if (form.get("client_secret") !== "secret")
      return respond(401, {
        error: "invalid_client",
        error_description: "Client authentication failed",
      });
    assert.equal(form.get("grant_type"), "client_credentials");
    assert.equal(form.get("scope"), "appstore::apps:readwrite");
    return respond(200, {
      access_token: "token-1",
      token_type: "bearer",
      expires_in: 3600,
    });
  }

  if (request.headers.authorization !== "Bearer token-1")
    return respond(403, { message: "Request is not authorized." });
  const prefix = `/v1/applications/${APP}/edits`;
  if (!url.pathname.startsWith(prefix))
    return respond(404, { message: "no such app" });
  const rest = url.pathname.slice(prefix.length);
  const etag = () => `"etag-${state.etag}"`;
  const needsMatch = () => request.headers["if-match"] === etag();
  const edit = state.openEdit;

  if (rest === "" && request.method === "GET")
    return edit ? respond(200, edit, etag()) : respond(200, null);
  if (rest === "" && request.method === "POST") {
    if (state.createStatus !== 200)
      return respond(state.createStatus, { message: "precondition failed" });
    state.openEdit = { id: "edit-1", status: "IN_PROGRESS" };
    return respond(200, state.openEdit, etag());
  }
  if (!edit || !rest.startsWith(`/${edit.id}`))
    return respond(404, { message: "no such edit" });
  const inEdit = rest.slice(edit.id.length + 1);

  if (inEdit === "" && request.method === "GET")
    return respond(200, edit, etag());
  if (inEdit === "" && request.method === "DELETE") {
    if (!needsMatch()) return respond(412, { message: "etag" });
    state.openEdit = null;
    state.deleted = true;
    return respond(204, null);
  }
  if (inEdit === "/apks" && request.method === "GET")
    return respond(200, state.apks);
  if (inEdit === "/binaries/published")
    return respond(200, { binaries: [{ displayName: "stream-tv-1.1.0.aab" }] });
  if (inEdit === "/apks/upload" && request.method === "POST") {
    const added = {
      id: "apk-new",
      name: "APK1",
      versionCode: 45,
      // Not part of Amazon's answer: a newly uploaded file has no DRM choice.
      drmMissing: true,
    };
    state.apks.push(added);
    state.uploaded = body;
    state.etag += 1;
    return respond(200, {
      id: added.id,
      name: added.name,
      versionCode: added.versionCode,
    });
  }
  const apk = inEdit.match(/^\/apks\/([^/]+)(\/replace|\/targeting)?$/);
  if (apk) {
    const found = state.apks.find((candidate) => candidate.id === apk[1]);
    if (!found) return respond(404, { message: "no such apk" });
    if (!apk[2] && request.method === "GET") return respond(200, found, etag());
    if (!apk[2] && request.method === "DELETE") {
      if (!needsMatch()) return respond(412, { message: "etag" });
      state.apks = state.apks.filter((candidate) => candidate !== found);
      state.etag += 1;
      return respond(204, null);
    }
    if (apk[2] === "/targeting" && request.method === "GET")
      return respond(200, state.targeting[found.id] ?? DEVICES, etag());
    if (apk[2] === "/targeting" && request.method === "PUT") {
      if (!needsMatch()) return respond(412, { message: "etag" });
      const asked = JSON.parse(body.toString());
      // A device Amazon has disabled for a file stays disabled, whatever is asked.
      const held = state.targeting[found.id] ?? DEVICES;
      state.targeting[found.id] = {
        ...asked,
        amazonDevices: asked.amazonDevices.map((device) =>
          held.amazonDevices.find((mine) => mine.id === device.id)?.status ===
          "DISABLED"
            ? { ...device, status: "DISABLED" }
            : device,
        ),
      };
      state.etag += 1;
      return respond(200, state.targeting[found.id], etag());
    }
    if (apk[2] === "/replace" && request.method === "PUT") {
      // Amazon's answer for a live file that was uploaded as an app bundle.
      if (state.liveFileIsBundle)
        return respond(400, {
          httpCode: 400,
          message: "Bad Request",
          errors: [
            {
              errorCode: "error_invalid_asset_id",
              errorMessage: "Invalid asset id.",
            },
          ],
        });
      if (!needsMatch() || state.staleReplace)
        return respond(412, { message: "etag" });
      state.uploaded = body;
      state.etag += 1;
      found.versionCode = 45;
      return respond(200, found, etag());
    }
  }
  if (inEdit === "/listings" && request.method === "GET")
    return respond(200, { listings: state.listings });
  const listing = inEdit.match(/^\/listings\/([^/]+)$/);
  if (listing && request.method === "GET")
    return respond(200, state.listings[listing[1]], etag());
  if (listing && request.method === "PUT") {
    if (!needsMatch()) return respond(412, { message: "etag" });
    state.listings[listing[1]] = JSON.parse(body.toString());
    if (state.flattenNotes)
      state.listings[listing[1]].recentChanges = state.listings[
        listing[1]
      ].recentChanges.replaceAll("\n", " ");
    state.etag += 1;
    return respond(200, state.listings[listing[1]], etag());
  }
  if (inEdit === "/validate" && request.method === "POST") {
    if (state.validateStatus !== 200)
      return respond(403, {
        errors: [{ errorMessage: "Screenshots missing" }],
      });
    const errors = [];
    if (state.apks.some((candidate) => candidate.drmMissing))
      errors.push({
        errorCode: "error_apk_drm_value_missing",
        errorMessage: "error_apk_drm_value_missing",
      });
    const bare = Object.keys(state.listings).find(
      (language) => !state.listings[language].recentChanges,
    );
    if (bare)
      errors.push({
        errorCode: "error_release_notes_incomplete",
        errorMessage: `Recent changes are missing for language ${bare} in this edit.`,
      });
    if (state.extraValidationError) errors.push(state.extraValidationError);
    return errors.length > 0
      ? respond(403, { httpCode: 403, message: "Forbidden", errors })
      : respond(200, edit, etag());
  }
  if (inEdit === "/commit" && request.method === "POST" && state.dropCommit) {
    // The service takes the submission, and the connection dies before its
    // answer gets out.
    state.committed = true;
    state.openEdit = { ...edit, status: "SUBMITTED" };
    return request.socket.destroy();
  }
  if (inEdit === "/commit" && request.method === "POST") {
    if (!needsMatch() || state.staleCommit)
      return respond(412, { message: "etag" });
    state.committed = true;
    state.openEdit = { ...edit, status: "SUBMITTED" };
    return respond(200, state.openEdit, etag());
  }
  return respond(404, {
    message: `stand-in has no ${request.method} ${url.pathname}`,
  });
}

before(async () => {
  apkPath = process.env.AMAZON_TEST_APK;
  if (!apkPath) {
    apkPath = join(mkdtempSync(join(tmpdir(), "amazon-submit-")), "app.apk");
    writeFileSync(apkPath, "not really an apk, only bytes to carry");
  }
  APK_BYTES = readFileSync(apkPath);
  server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      handle(request, Buffer.concat(chunks), (status, json, etag) => {
        response.writeHead(status, {
          "Content-Type": "application/json",
          ...(etag ? { ETag: etag } : {}),
        });
        response.end(json == null ? "" : JSON.stringify(json));
      });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  state = freshState();
});

const run = (options = {}) =>
  submitToAmazon({
    apkPath,
    appId: APP,
    clientId: "id",
    clientSecret: "secret",
    versionCode: 45,
    notes: "What changed",
    apiBase: base,
    tokenUrl: `${base}/token`,
    log: () => {},
    ...options,
  });
const sent = (method, suffix) =>
  state.requests.filter(
    (request) => request.method === method && request.path.endsWith(suffix),
  );

test("a submission replaces the APK, validates and commits", async () => {
  const result = await run();
  assert.deepEqual(result, {
    editId: "edit-1",
    committed: true,
    status: "SUBMITTED",
  });
  assert.equal(state.committed, true);
  assert.equal(state.deleted, false);
  assert.ok(state.uploaded.equals(APK_BYTES));
  const [replace] = sent("PUT", "/replace");
  assert.equal(
    replace.headers["content-type"],
    "application/vnd.android.package-archive",
  );
  assert.equal(replace.headers["content-length"], String(APK_BYTES.length));
  assert.equal(replace.headers.filename, basename(apkPath));
  assert.equal(sent("POST", "/validate").length, 1);
  // A new edit has no release notes; the ones given go to the listing.
  assert.equal(sent("PUT", "/listings/en-US").length, 1);
  assert.equal(state.listings["en-US"].recentChanges, "What changed");
});

test("a submission without release notes stops before anything is sent", async () => {
  await assert.rejects(run({ notes: undefined }), /wants release notes/);
  assert.equal(state.requests.length, 0);
});

/** The live version as Amazon lists one that was uploaded as an app bundle. */
function liveBundle() {
  state.liveFileIsBundle = true;
  state.apks = [{ id: "bundle-1", name: "AAB3", versionCode: 44 }];
}

test("a live bundle: the APK takes its place and the draft is left for the console", async () => {
  liveBundle();
  const lines = [];
  const result = await run({ log: (line) => lines.push(line) });
  assert.deepEqual(result, {
    editId: "edit-1",
    committed: false,
    needsConsole: true,
  });
  // The bundle is out, the APK is in, the notes are set.
  assert.equal(sent("DELETE", "/apks/bundle-1").length, 1);
  assert.deepEqual(
    state.apks.map((apk) => apk.id),
    ["apk-new"],
  );
  assert.ok(state.uploaded.equals(APK_BYTES));
  assert.equal(state.listings["en-US"].recentChanges, "What changed");
  // Its devices were the bundle's already: nothing to set.
  assert.equal(sent("PUT", "/targeting").length, 0);
  // Nothing is submitted, and the draft is still there for the console.
  assert.equal(sent("POST", "/commit").length, 0);
  assert.equal(state.committed, false);
  assert.equal(state.deleted, false);
  assert.deepEqual(state.openEdit, { id: "edit-1", status: "IN_PROGRESS" });
  assert.match(
    lines.at(-1),
    /NOT SUBMITTED.*Allow Amazon to apply DRM.*Submit for Review/,
  );
});

test("a live bundle, dry run: the same steps, then the draft is deleted", async () => {
  liveBundle();
  const result = await run({ dryRun: true });
  assert.deepEqual(result, {
    editId: "edit-1",
    committed: false,
    needsConsole: true,
  });
  assert.equal(sent("DELETE", "/apks/bundle-1").length, 1);
  assert.equal(sent("POST", "/apks/upload").length, 1);
  assert.equal(state.deleted, true);
  assert.equal(state.openEdit, null);
});

test("a live bundle: devices the new file gets wrong are set to the bundle's", async () => {
  liveBundle();
  // Amazon offers the new file to Windows 11, which the bundle was not.
  state.targeting["apk-new"] = {
    ...DEVICES,
    amazonDevices: DEVICES.amazonDevices.map((device) =>
      device.id === "d3" ? { ...device, status: "TARGETING" } : device,
    ),
  };
  const result = await run();
  assert.equal(result.needsConsole, true);
  assert.equal(sent("PUT", "/apks/apk-new/targeting").length, 1);
  assert.deepEqual(
    targetingDifferences(DEVICES, state.targeting["apk-new"]),
    [],
  );
  assert.equal(state.deleted, false);
});

test("a live bundle: a device the APK cannot be offered to stops the run", async () => {
  liveBundle();
  state.targeting["apk-new"] = {
    ...DEVICES,
    amazonDevices: DEVICES.amazonDevices.map((device) =>
      device.id === "d2" ? { ...device, status: "DISABLED" } : device,
    ),
  };
  await assert.rejects(
    run(),
    /cannot be offered to the devices the bundle was: Fire HD 10: was TARGETING, is DISABLED/,
  );
  assert.equal(state.committed, false);
  assert.equal(state.deleted, true);
});

test("a live bundle: an objection beside the DRM choice deletes the draft", async () => {
  liveBundle();
  state.extraValidationError = {
    errorCode: "error_screenshots_missing",
    errorMessage: "Screenshots missing",
  };
  await assert.rejects(
    run(),
    /validate answered 403.*error_apk_drm_value_missing.*error_screenshots_missing/,
  );
  assert.equal(state.committed, false);
  assert.equal(state.deleted, true);
});

test("a replace Amazon refuses for another reason is a failure like any other", async () => {
  state.staleReplace = true;
  await assert.rejects(run(), /replace answered 412/);
  assert.equal(sent("POST", "/apks/upload").length, 0);
  assert.equal(state.deleted, true);
});

test("release notes are written to every language of the listing", async () => {
  state.listings["de-DE"] = {
    language: "de-DE",
    title: "Stream TV",
    recentChanges: "Alt",
  };
  await run({ notes: "Fixes the play/pause key" });
  assert.equal(
    state.listings["en-US"].recentChanges,
    "Fixes the play/pause key",
  );
  assert.equal(
    state.listings["de-DE"].recentChanges,
    "Fixes the play/pause key",
  );
  assert.equal(state.listings["en-US"].title, "Stream TV");
  assert.equal(state.committed, true);
});

test("notes of several lines reach the listing line for line, and the log says so", async () => {
  const notes = "- TV: one thing.\n- Phone: another.\n- A third.";
  const lines = [];
  await run({ notes, log: (line) => lines.push(line) });
  assert.equal(state.listings["en-US"].recentChanges, notes);
  assert.ok(
    lines.includes(
      `amazon: release notes set for en-US: 3 line(s), ${notes.length} characters, and Amazon holds them as sent`,
    ),
    lines.join("\n"),
  );
});

test("the log says when Amazon holds the notes differently from what was sent", async () => {
  state.flattenNotes = true;
  const lines = [];
  await run({ notes: "one\ntwo", log: (line) => lines.push(line) });
  assert.ok(
    lines.includes(
      "amazon: release notes set for en-US: 2 line(s), 7 characters. Amazon holds them changed: 1 line(s), 7 characters",
    ),
    lines.join("\n"),
  );
});

test("a dry run uploads and validates, then deletes its edit and commits nothing", async () => {
  const result = await run({ dryRun: true, notes: undefined });
  assert.deepEqual(result, { editId: "edit-1", committed: false });
  // No notes were given: the rehearsal borrows some, so validation can pass.
  assert.match(
    sent("PUT", "/listings/en-US")[0].body.toString(),
    /Rehearsal only/,
  );
  assert.ok(state.uploaded.equals(APK_BYTES));
  assert.equal(sent("POST", "/validate").length, 1);
  assert.equal(sent("POST", "/commit").length, 0);
  assert.equal(state.committed, false);
  assert.equal(state.deleted, true);
  assert.equal(state.openEdit, null);
});

test("an edit that is already open is left exactly as it is", async () => {
  state.openEdit = { id: "console-edit", status: "IN_PROGRESS" };
  await assert.rejects(
    run(),
    /already holds an upcoming version.*console-edit/,
  );
  assert.deepEqual(state.openEdit, {
    id: "console-edit",
    status: "IN_PROGRESS",
  });
  const changes = state.requests.filter(
    (request) => request.method !== "GET" && request.path !== "/token",
  );
  assert.deepEqual(changes, []);
});

test("a version in review (412 on create) stops the run with nothing to clean up", async () => {
  state.createStatus = 412;
  await assert.rejects(run(), /pending or in review/);
  assert.equal(sent("DELETE", "").length, 0);
});

test("a live version with no APK stops the run and names what Amazon has", async () => {
  state.apks = [];
  await assert.rejects(
    run(),
    /no APK this API can replace.*stream-tv-1\.1\.0\.aab/,
  );
  assert.equal(state.uploaded, null);
  assert.equal(state.deleted, true);
});

test("more than one APK needs AMAZON_APK_ID, and takes it", async () => {
  state.apks.push({ id: "apk-2", name: "tablet.apk", versionCode: 44 });
  await assert.rejects(run(), /has 2 APKs.*AMAZON_APK_ID/);
  assert.equal(state.deleted, true);

  state = freshState({ apks: [...state.apks] });
  await run({ apkId: "apk-2" });
  assert.equal(sent("PUT", "/apks/apk-2/replace").length, 1);
  assert.equal(state.committed, true);
});

test("a versionCode Amazon already has is refused before any upload", async () => {
  state.apks[0].versionCode = 45;
  await assert.rejects(run(), /already has versionCode 45/);
  assert.equal(state.uploaded, null);
  assert.equal(state.deleted, true);
});

test("a failed validation deletes the edit and submits nothing", async () => {
  state.validateStatus = 403;
  await assert.rejects(run(), /validate answered 403.*Screenshots missing/);
  assert.equal(state.committed, false);
  assert.equal(state.deleted, true);
});

test("a submission whose answer is lost leaves the edit alone and says to look", async () => {
  state.dropCommit = true;
  await assert.rejects(run(), /answer never arrived.*edit-1 is left alone/i);
  assert.equal(sent("DELETE", "/edit-1").length, 0);
  assert.equal(state.deleted, false);
});

test("a submission Amazon refuses (412) is cleaned up like any other failure", async () => {
  state.staleCommit = true;
  await assert.rejects(run(), /commit answered 412/);
  assert.equal(state.committed, false);
  assert.equal(state.deleted, true);
});

test("wrong credentials fail at the token with a reason and no secret in the message", async () => {
  await assert.rejects(run({ clientSecret: "wrong-secret-value" }), (error) => {
    assert.match(
      error.message,
      /did not give an access token \(401, Client authentication failed\)/,
    );
    assert.doesNotMatch(error.message, /wrong-secret-value/);
    return true;
  });
  assert.equal(state.requests.length, 1);
});

/** The script as the workflow runs it: a process, its settings in the environment. */
function runScript(args, env) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [SCRIPT, ...args],
      {
        env: {
          PATH: process.env.PATH,
          AMAZON_API_BASE: base,
          AMAZON_TOKEN_URL: `${base}/token`,
          ...env,
        },
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
}
const CREDENTIALS = {
  AMAZON_CLIENT_ID: "id",
  AMAZON_CLIENT_SECRET: "secret",
  AMAZON_APP_ID: APP,
};

test("as a command: DRY_RUN and RELEASE_NOTES come from the environment", async () => {
  const result = await runScript(["--apk", apkPath, "--version-code", "45"], {
    ...CREDENTIALS,
    DRY_RUN: "true",
    RELEASE_NOTES: "Notes from the workflow",
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /DRY RUN/);
  assert.match(result.stdout, /dry run finished/);
  assert.equal(sent("PUT", "/listings/en-US").length, 1);
  assert.equal(state.committed, false);
  assert.equal(state.deleted, true);
});

test("as a command: DRY_RUN=false submits with its notes", async () => {
  const result = await runScript(["--apk", apkPath, "--version-code", "45"], {
    ...CREDENTIALS,
    DRY_RUN: "false",
    RELEASE_NOTES: "Notes from the workflow",
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(state.committed, true);
  assert.equal(
    state.listings["en-US"].recentChanges,
    "Notes from the workflow",
  );
});

test("as a command: notes of several lines in RELEASE_NOTES arrive line for line", async () => {
  const notes = "- TV: one thing.\n- Phone: another.";
  const result = await runScript(["--apk", apkPath, "--version-code", "45"], {
    ...CREDENTIALS,
    DRY_RUN: "false",
    RELEASE_NOTES: `${notes}\n`,
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(state.listings["en-US"].recentChanges, notes);
  assert.match(
    result.stdout,
    /release notes set for en-US: 2 line\(s\), 34 characters/,
  );
});

test("as a command: DRY_RUN=false with empty notes exits 1 and sends nothing", async () => {
  const result = await runScript(["--apk", apkPath, "--version-code", "45"], {
    ...CREDENTIALS,
    DRY_RUN: "false",
    RELEASE_NOTES: "",
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /wants release notes/);
  assert.equal(state.requests.length, 0);
});

test("as a command: a live bundle leaves the draft and exits 1 with what is left to do", async () => {
  liveBundle();
  const result = await runScript(["--apk", apkPath, "--version-code", "45"], {
    ...CREDENTIALS,
    DRY_RUN: "false",
    RELEASE_NOTES: "Notes from the workflow",
  });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /NOT SUBMITTED/);
  assert.match(result.stderr, /one step is left for you/);
  assert.equal(state.committed, false);
  assert.equal(state.deleted, false);
});

test("as a command: a live bundle in a dry run exits 0 and deletes the draft", async () => {
  liveBundle();
  const result = await runScript(["--apk", apkPath, "--version-code", "45"], {
    ...CREDENTIALS,
    DRY_RUN: "true",
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /A real run stops here and leaves the draft/);
  assert.equal(state.deleted, true);
});

test("as a command: a missing variable is named and nothing is sent", async () => {
  const result = await runScript(["--apk", apkPath], {
    AMAZON_CLIENT_ID: "id",
    AMAZON_APP_ID: APP,
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Missing AMAZON_CLIENT_SECRET/);
  assert.equal(state.requests.length, 0);
});

test("as a command: a failure exits 1 with the reason on stderr", async () => {
  state.apks[0].versionCode = 99;
  const result = await runScript(["--apk", apkPath, "--version-code", "45"], {
    ...CREDENTIALS,
    RELEASE_NOTES: "Notes from the workflow",
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /already has versionCode 99/);
  assert.equal(state.deleted, true);
});

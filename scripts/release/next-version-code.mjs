#!/usr/bin/env node
/**
 * Moves the Android versionCode that EAS holds for this app up by one, and
 * prints the new number. The store release workflow runs it before the build.
 *
 * Every store upload needs a versionCode above the last one. The versionCode
 * lives on EAS's servers (eas.json: appVersionSource "remote") and the build
 * takes whatever is there. The usual way to move it is `"autoIncrement": true`
 * on the build profile, but that is an edit to eas.json, and eas.json is one of
 * the files the runtime version is a fingerprint of: the edit would cut the
 * builds people have installed off from OTA updates. The other way,
 * `eas build:version:set`, only works at a prompt.
 *
 * So this does what autoIncrement does, with the same two requests EAS CLI
 * makes (LatestAppVersion, CreateAppVersionMutation). They are EAS CLI's own
 * calls, not a documented API: if Expo changes them this fails here, before
 * the build, and the number can be set by hand with `eas build:version:set`.
 *
 * Environment: EXPO_TOKEN (every workflow job has one).
 */
import { readFileSync } from "node:fs";

const GRAPHQL_URL = "https://api.expo.dev/graphql";

const LATEST_VERSION = `
  query LatestAppVersion($appId: String!, $platform: AppPlatform!, $applicationIdentifier: String!) {
    app {
      byId(appId: $appId) {
        id
        latestAppVersionByPlatformAndApplicationIdentifier(
          platform: $platform
          applicationIdentifier: $applicationIdentifier
        ) {
          id
          storeVersion
          buildVersion
        }
      }
    }
  }`;

const CREATE_VERSION = `
  mutation CreateAppVersionMutation($appVersionInput: AppVersionInput!) {
    appVersion {
      createAppVersion(appVersionInput: $appVersionInput) {
        id
      }
    }
  }`;

async function graphql(query, variables) {
  const response = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.EXPO_TOKEN}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body || body.errors?.length) {
    const reason =
      body?.errors?.map((error) => error.message).join("; ") ??
      `HTTP ${response.status}`;
    throw new Error(`EAS did not accept the request: ${reason}`);
  }
  return body.data;
}

async function main() {
  if (!process.env.EXPO_TOKEN)
    throw new Error(
      "EXPO_TOKEN is not set. This runs inside an EAS workflow job.",
    );

  const app = JSON.parse(readFileSync("app.json", "utf8")).expo;
  const appId = app.extra?.eas?.projectId;
  const applicationIdentifier = app.android?.package;
  // The version name: app.json has none, so Expo takes package.json's.
  const storeVersion =
    app.version ?? JSON.parse(readFileSync("package.json", "utf8")).version;
  if (!appId || !applicationIdentifier || !storeVersion) {
    throw new Error(
      "app.json must have extra.eas.projectId and android.package, and the app a version.",
    );
  }

  const data = await graphql(LATEST_VERSION, {
    appId,
    platform: "ANDROID",
    applicationIdentifier,
  });
  const latest =
    data.app.byId.latestAppVersionByPlatformAndApplicationIdentifier;
  const current = Number(latest?.buildVersion);
  if (!Number.isInteger(current) || current < 1) {
    throw new Error(
      `EAS holds no usable versionCode for ${applicationIdentifier} (found ${JSON.stringify(latest?.buildVersion)}). Set one with: eas build:version:set -p android -e production_tv`,
    );
  }

  const next = current + 1;
  await graphql(CREATE_VERSION, {
    appVersionInput: {
      appId,
      platform: "ANDROID",
      applicationIdentifier,
      storeVersion,
      buildVersion: String(next),
    },
  });
  console.error(`versionCode ${current} -> ${next} (version ${storeVersion})`);
  console.log(next);
}

main().catch((error) => {
  console.error(`next-version-code: ${error.message}`);
  process.exit(1);
});

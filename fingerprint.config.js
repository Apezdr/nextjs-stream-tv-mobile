// The runtime version is this project's fingerprint (app.json: runtimeVersion
// policy "fingerprint"). By default the fingerprint hashes the whole Expo
// config, version name included, so naming a release (package.json "version")
// made a new runtime version and cut the new build off from the OTAs of the
// build before it, though nothing native had changed.
//
// ExpoConfigVersions leaves the version name and the build numbers out of the
// hash. Native changes (packages, patches, plugins, app.json) still move it.

/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: ["ExpoConfigVersions"],
};

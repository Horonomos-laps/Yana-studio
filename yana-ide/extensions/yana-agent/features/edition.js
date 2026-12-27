'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// What differs between the Mac build (Yana Studio inside Yana.app, with the Swift app) and the Windows build
// (Yana Studio alone, no Swift app). Pure functions: the caller passes the platform, so the tests can try them all.
// On macOS every answer here is exactly what the code used before this file existed.

const path = require('node:path');

/** Folder the Swift app and the IDE share for hand-over files. On Windows there is no Swift app, the folder is simply unused. */
function stateDir(platform, env, home) {
	if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'YanaApp');
	if (platform === 'win32') return path.win32.join(env.APPDATA || path.win32.join(home, 'AppData', 'Roaming'), 'YanaApp');
	return path.join(env.XDG_STATE_HOME || path.join(home, '.local', 'state'), 'YanaApp');
}

/** Where the IDE looks for yana-rt, in order. The folder next to the app (resources/runtime) comes last, as before. */
function runtimeSearchDirs(platform, env, home, resourcesPath) {
	const bundled = resourcesPath ? [path.join(resourcesPath, 'runtime')] : [];
	if (platform === 'win32') {
		const local = env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local');
		return [path.win32.join(local, 'Yana', 'bin'), path.win32.join(home, '.cargo', 'bin'), ...bundled];
	}
	return [path.join(home, '.local', 'bin'), path.join(home, '.cargo', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...bundled];
}

/** Release tag of the Studio download this build should offer. The Mac IDE alone is ide-v<version> (studio-v tags start the older desktop build). The Windows edition has its own releases, win-v<version>, built together with the Mac app and carrying the same version number. */
function studioTagPattern(platform, bundled = false) {
	if (bundled) return /^app-v(\d+\.\d+\.\d+)$/i; // Studio inside Yana.app comes with the app's own release, same number
	return platform === 'win32' ? /^win-v(\d+\.\d+\.\d+)$/i : /^ide-v(\d+\.\d+\.\d+)$/i;
}

function studioDownloadLabel(platform) {
	return platform === 'win32' ? 'Download ZIP' : 'Download Installer (DMG / App)';
}

/** A release counts for this build only if it carries a file for it: the Windows build needs the -win-x64.zip asset. */
function hasPlatformAsset(platform, assets) {
	if (platform !== 'win32') return true;
	return Array.isArray(assets) && assets.some(asset => /-win-x64\.zip$/.test(String(asset?.name || '')));
}

/** Whether Yana Studio is part of a bigger app that updates it (the Mac build inside Yana.app). */
function bundledInApp(platform, appRoot) {
	// Decided by the path alone, as before: a Windows path never contains a .app bundle, so no platform check is needed.
	return String(appRoot).includes('.app/Contents/Applications/');
}

/** The Yana.app around this Studio, or null when Studio is installed alone. */
function outerApp(appRoot) {
	const at = String(appRoot).indexOf('.app/Contents/Applications/');
	return at < 0 ? null : String(appRoot).slice(0, at + '.app'.length);
}

/** Installing yana-rt by script needs bash, brew and pipx: only the Mac and Linux builds can do that. */
function canInstallRuntimeByScript(platform) {
	return platform !== 'win32';
}

module.exports = { hasPlatformAsset, stateDir, runtimeSearchDirs, studioTagPattern, studioDownloadLabel, bundledInApp, outerApp, canInstallRuntimeByScript };

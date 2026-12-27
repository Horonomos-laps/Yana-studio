'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// In-app update for Yana Studio installed alone on a Mac (inside Yana.app the Yana app updates both).
// The download checks are the ones of the Windows edition (win-update.js). On top of them, always required here:
//   - `<zip>.sig`, an Ed25519 signature over "yana-update-v1\n<name>\n<sha256>\n" made with the key that also signs
//     the updates of the Yana app (its private half is only in the releaser's Keychain);
//   - the unpacked app is a Yana Studio of the announced version, with an intact code seal and no link that leaves it.
// The swap is a fixed script that starts after the checks and waits for the app to close.

const fsp = require('node:fs/promises');
const path = require('node:path');
const shared = require('./win-update');

const APP_NAME = 'Yana Studio.app';
const ASSET_PATTERN = /^Yana-Studio-(\d+\.\d+\.\d+)-mac-arm64\.zip$/;
const PUBLIC_KEY = 'dpMzbW4MTKc33tpyzguqL8axdXv1PKv1pjzTMllbqDw='; // the public half, as SUPublicEDKey in Yana.app
const DER_PREFIX = Buffer.from('302a300506032b6570032100', 'hex'); // what comes before a raw Ed25519 key in SPKI form

const spki = raw => Buffer.concat([DER_PREFIX, Buffer.from(raw, 'base64')]).toString('base64');

/** What to download from a release object (GitHub API shape), or null when it holds no usable and signed Mac zip. */
function pickAsset(release) {
	const tag = /^ide-v(\d+\.\d+\.\d+)$/.exec(release?.tag_name || '');
	if (!tag || release.draft || release.prerelease) return null;
	const prefix = `${shared.RELEASE_BASE}${release.tag_name}/`;
	const assets = (release.assets || []).filter(asset => String(asset.browser_download_url || '').startsWith(prefix));
	const zip = assets.find(asset => ASSET_PATTERN.test(asset.name || ''));
	const digest = /^sha256:([0-9a-f]{64})$/.exec(zip?.digest || '');
	if (!zip || !digest || ASSET_PATTERN.exec(zip.name)[1] !== tag[1]) return null;
	if (!Number.isInteger(zip.size) || zip.size <= 0 || zip.size > shared.MAX_ZIP_BYTES) return null;
	const sig = assets.find(asset => asset.name === `${zip.name}.sig`);
	if (!sig) return null;
	return { version: tag[1], name: zip.name, url: zip.browser_download_url, size: zip.size, sha256: digest[1], signatureUrl: sig.browser_download_url };
}

function verifySignature({ name, sha256, signatureBase64, publicKey = PUBLIC_KEY }) {
	return shared.verifySignature({ name, sha256, signatureBase64, publicKey: spki(publicKey) });
}

/** The installed app from VS Code's appRoot, or '' where it cannot be replaced: a disk image, or macOS's read-only copy. */
function installFrom(appRoot) {
	const end = `/${APP_NAME}/Contents/Resources/app`;
	const root = String(appRoot);
	if (!root.endsWith(end) || root.startsWith('/Volumes/') || root.includes('/AppTranslocation/') || root.includes('.app/Contents/Applications/')) return '';
	return root.slice(0, -'/Contents/Resources/app'.length);
}

/** Returns '' when `app` is a Yana Studio of the announced version, else the reason. */
async function checkUnpacked(app, version) {
	const executable = await fsp.stat(path.join(app, 'Contents', 'MacOS', 'Yana Studio')).then(stat => stat.isFile(), () => false);
	if (!executable) return `${APP_NAME} is missing or incomplete`;
	let product;
	try {
		product = JSON.parse(await fsp.readFile(path.join(app, 'Contents', 'Resources', 'app', 'product.json'), 'utf8'));
	} catch {
		return 'product.json is missing or unreadable';
	}
	if (product.nameShort !== 'Yana Studio') return 'this is not Yana Studio';
	if (product.yanaStudioVersion !== version) return `version ${product.yanaStudioVersion || 'unknown'} is not ${version}`;
	const stack = [app];
	while (stack.length) {
		const dir = stack.pop();
		for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) stack.push(full);
			if (!entry.isSymbolicLink()) continue; // a Mac framework holds links of its own; none may lead outside
			const target = path.resolve(dir, await fsp.readlink(full));
			if (target !== app && !target.startsWith(app + path.sep)) return `a link leads outside the update: ${entry.name}`;
		}
	}
	return '';
}

/** The environment for an app started from here. `open` passes ours on, and with ELECTRON_RUN_AS_NODE Studio quits at once. */
function appEnvironment(env = process.env) {
	return Object.fromEntries(Object.entries(env).filter(([name]) => !/^(ELECTRON|VSCODE)_/.test(name)));
}

// $1 the installed app, $2 the work folder next to it (holding "Yana Studio.app"), $3 the log.
// Every value is only ever used quoted; nothing is built from them into code.
const SWAP_SCRIPT = `#!/bin/bash
install="$1"; work="$2"; log="$3"
say() { printf '%s %s\\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" >> "$log"; }
running() { /bin/ps -axo comm= | /usr/bin/grep -qF -- "$install/Contents/"; }
say 'waiting for the app to close'
for _ in $(seq 1 240); do running || break; sleep 0.5; done
if running; then
	say 'the app did not close in time, nothing was changed'
	/bin/rm -rf -- "$work"
	exit 1
fi
sleep 1
if /bin/mv -- "$install" "$work/old.app"; then
	if /bin/mv -- "$work/${APP_NAME}" "$install"; then
		say 'new version in place'
		/bin/mv -- "$work/old.app" "$HOME/.Trash/Yana Studio (old $(date +%s)).app" 2>> "$log" || say 'the old version was removed'
		/bin/rm -rf -- "$work"
	else
		/bin/mv -- "$work/old.app" "$install" && say 'the swap failed, the old version was put back' && /bin/rm -rf -- "$work"
	fi
else
	say 'the installed app could not be moved, nothing was changed'
	/bin/rm -rf -- "$work"
fi
/usr/bin/open "$install"
`;

module.exports = { APP_NAME, PUBLIC_KEY, SWAP_SCRIPT, pickAsset, verifySignature, installFrom, checkUnpacked, appEnvironment };

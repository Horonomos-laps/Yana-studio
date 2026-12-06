'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// In-app update for the Windows edition: download the new zip, check it, unpack it next to the install, then a fixed
// script swaps the folders once the app has closed and starts the new one. If anything fails the old folder is put back.
//
// What is checked before anything is replaced:
//   - the zip comes from this project's GitHub release (https, known hosts, the size GitHub lists);
//   - its SHA-256 equals the digest GitHub lists for that asset;
//   - when the product carries `yanaUpdatePublicKey`, the release must also hold `<zip>.sig`, an Ed25519 signature
//     over "yana-update-v1\n<name>\n<sha256>\n" that verifies with that key (like Sparkle's EdDSA on the Mac);
//   - the unpacked folder is a Yana Studio of the announced version.
// The pure parts are exported and tested on any machine. The folder swap itself is a PowerShell script that can only
// run on Windows.

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const RELEASE_BASE = 'https://github.com/Horonomos-laps/Yana-studio/releases/download/';
const DOWNLOAD_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const ASSET_PATTERN = /^Yana-Studio-(\d+\.\d+\.\d+)-win-x64\.zip$/;
const MAX_ZIP_BYTES = 800 * 1024 * 1024;
const EXE_NAME = 'Yana Studio.exe';
const SIGNATURE_PREFIX = 'yana-update-v1';

/** Version compare for x.y.z: -1, 0 or 1. */
function compareVersions(a, b) {
	const pa = String(a).split('.').map(Number);
	const pb = String(b).split('.').map(Number);
	for (let i = 0; i < 3; i++) {
		if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
	}
	return 0;
}

/** What to download from a release object (GitHub API shape), or null when it does not hold a usable Windows zip. */
function pickAsset(release) {
	const tag = /^win-v(\d+\.\d+\.\d+)$/.exec(release?.tag_name || '');
	if (!tag || release.draft || release.prerelease) return null;
	const prefix = `${RELEASE_BASE}${release.tag_name}/`;
	const zip = (release.assets || []).find(asset => ASSET_PATTERN.test(asset.name || '') && String(asset.browser_download_url || '').startsWith(prefix));
	if (!zip) return null;
	const match = ASSET_PATTERN.exec(zip.name);
	const digest = /^sha256:([0-9a-f]{64})$/.exec(zip.digest || '');
	if (match[1] !== tag[1] || !digest || !Number.isInteger(zip.size) || zip.size <= 0 || zip.size > MAX_ZIP_BYTES) return null;
	const sig = (release.assets || []).find(asset => asset.name === `${zip.name}.sig` && String(asset.browser_download_url || '').startsWith(prefix));
	return { version: tag[1], name: zip.name, url: zip.browser_download_url, size: zip.size, sha256: digest[1], signatureUrl: sig ? sig.browser_download_url : '' };
}

/** A download may be redirected, but only to GitHub's own hosts and only over https. */
function isAllowedDownloadUrl(url) {
	try {
		const parsed = new URL(url);
		return parsed.protocol === 'https:' && !parsed.username && !parsed.password && DOWNLOAD_HOSTS.includes(parsed.hostname);
	} catch {
		return false;
	}
}

function signedMessage(name, sha256) {
	return Buffer.from(`${SIGNATURE_PREFIX}\n${name}\n${sha256}\n`, 'utf8');
}

/** True when `signatureBase64` is a valid Ed25519 signature of this download under `publicKey` (PEM or base64 DER). */
function verifySignature({ name, sha256, signatureBase64, publicKey }) {
	try {
		const text = String(publicKey).trim();
		const key = text.includes('BEGIN') ? crypto.createPublicKey(text) : crypto.createPublicKey({ key: Buffer.from(text, 'base64'), format: 'der', type: 'spki' });
		if (key.asymmetricKeyType !== 'ed25519') return false;
		return crypto.verify(null, signedMessage(name, sha256), key, Buffer.from(String(signatureBase64).trim(), 'base64'));
	} catch {
		return false;
	}
}

/** The install folder (the one holding "Yana Studio.exe") from VS Code's appRoot and the running exe. */
function installDirFrom(appRoot, execPath) {
	const fromRoot = path.win32.resolve(appRoot, '..', '..');
	const fromExe = path.win32.dirname(execPath);
	return path.win32.basename(execPath).toLowerCase() === EXE_NAME.toLowerCase() && fromRoot.toLowerCase() === fromExe.toLowerCase() ? fromExe : '';
}

/** Arguments for the swap script are plain absolute Windows paths: no quotes, line breaks or ".." anywhere. */
function isPlainWindowsPath(value) {
	const text = String(value || '');
	return /^[A-Za-z]:\\/.test(text) && !/["'`$%\r\n\0|&;<>^]/.test(text) && !text.split('\\').includes('..') && text.length < 260;
}

/** Checks an unpacked folder: it must be a Yana Studio of the announced version. Returns '' when fine, else the reason. */
async function checkUnpacked(dir, version) {
	const exe = path.join(dir, EXE_NAME);
	const exists = await fsp.stat(exe).then(stat => stat.isFile(), () => false);
	if (!exists) return `${EXE_NAME} is missing`;
	let product;
	try {
		product = JSON.parse(await fsp.readFile(path.join(dir, 'resources', 'app', 'product.json'), 'utf8'));
	} catch {
		return 'product.json is missing or unreadable';
	}
	if (product.nameShort !== 'Yana Studio') return 'this is not Yana Studio';
	if (product.yanaStudioVersion !== version) return `version ${product.yanaStudioVersion || 'unknown'} is not ${version}`;
	// a zip must not smuggle in links that point outside the folder
	const stack = [dir];
	while (stack.length) {
		for (const entry of await fsp.readdir(stack.pop(), { withFileTypes: true })) {
			const full = path.join(entry.parentPath || entry.path, entry.name);
			if (entry.isSymbolicLink()) return `a link was found inside the update: ${entry.name}`;
			if (entry.isDirectory()) stack.push(full);
		}
	}
	return '';
}

/**
 * Downloads `url` to `dest` and checks it on the way: https on GitHub's hosts (also after redirects), exactly `size`
 * bytes, and the given SHA-256. On any failure the partly written file is removed and an error is thrown.
 * `fetchImpl` is injectable so this can be tested without a network.
 */
async function download({ url, dest, size, sha256, onProgress, fetchImpl = fetch }) {
	if (!isAllowedDownloadUrl(url)) throw new Error('the download address is not an allowed GitHub address');
	if (!Number.isInteger(size) || size <= 0 || size > MAX_ZIP_BYTES) throw new Error('the announced size is not acceptable');
	const response = await fetchImpl(url, { redirect: 'follow', headers: { 'User-Agent': 'Yana-Studio-Update' } });
	if (!response.ok) throw new Error(`the download failed (HTTP ${response.status})`);
	if (!isAllowedDownloadUrl(response.url || url)) throw new Error('the download was redirected to an address that is not allowed');
	const announced = Number(response.headers?.get?.('content-length') || 0);
	if (announced && announced !== size) throw new Error('the size of the download is not the size GitHub lists');
	const hash = crypto.createHash('sha256');
	const out = fs.createWriteStream(dest, { flags: 'wx' });
	const finished = new Promise((resolve, reject) => { out.on('finish', resolve); out.on('error', reject); });
	finished.catch(() => {});
	let received = 0;
	try {
		for await (const chunk of response.body) {
			received += chunk.length;
			if (received > size) throw new Error('the download is larger than announced');
			hash.update(chunk);
			if (!out.write(chunk)) await new Promise(resolve => out.once('drain', resolve));
			onProgress?.(received / size);
		}
		out.end();
		await finished;
		if (received !== size) throw new Error('the download is smaller than announced');
		if (hash.digest('hex') !== sha256) throw new Error('the download does not match its SHA-256');
	} catch (error) {
		out.destroy();
		await fsp.rm(dest, { force: true });
		throw error;
	}
}

/** SHA-256 of a file, streamed. */
function sha256OfFile(file) {
	return new Promise((resolve, reject) => {
		const hash = crypto.createHash('sha256');
		fs.createReadStream(file).on('data', chunk => hash.update(chunk)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
	});
}

// The swap: wait for the app to close, move the old folder aside, move the new one in, start it. On any failure the
// old folder is put back and started again. A portable "data" folder inside the install travels with the new one.
// All values arrive as parameters (validated by isPlainWindowsPath); nothing is built from them into code.
const SWAP_SCRIPT = `param(
	[Parameter(Mandatory)][string]$Install,
	[Parameter(Mandatory)][string]$Staging,
	[Parameter(Mandatory)][string]$Exe,
	[Parameter(Mandatory)][string]$Log
)
$ErrorActionPreference = 'Stop'
$backup = "$Install.old"
function Say($message) { Add-Content -LiteralPath $Log -Value ("{0} {1}" -f (Get-Date -Format o), $message) }
function Running {
	$prefix = $Install.TrimEnd('\\') + '\\'
	@(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase) }).Count -gt 0
}
function Restore {
	if (-not (Test-Path -LiteralPath $Install) -and (Test-Path -LiteralPath $backup)) {
		Rename-Item -LiteralPath $backup -NewName (Split-Path $Install -Leaf)
		Say 'old version put back'
	}
}
try {
	Say 'waiting for the app to close'
	$deadline = (Get-Date).AddSeconds(120)
	while ((Running) -and ((Get-Date) -lt $deadline)) { Start-Sleep -Milliseconds 500 }
	if (Running) { throw 'the app did not close in time' }
	Start-Sleep -Seconds 2
	if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Recurse -Force }
	Rename-Item -LiteralPath $Install -NewName (Split-Path $backup -Leaf)
	try {
		Move-Item -LiteralPath $Staging -Destination $Install
		$data = Join-Path $backup 'data'
		if (Test-Path -LiteralPath $data) { Move-Item -LiteralPath $data -Destination (Join-Path $Install 'data') }
	} catch {
		Say "swap failed: $_"
		if (Test-Path -LiteralPath $Install) { Remove-Item -LiteralPath $Install -Recurse -Force }
		Restore
		throw
	}
	Say 'new version in place'
} catch {
	Say "update failed: $_"
	Restore
}
try { Start-Process -FilePath (Join-Path $Install $Exe) } catch { Say "could not start: $_" }
`;

function swapArguments({ install, staging, logFile, scriptFile }) {
	for (const value of [install, staging, logFile, scriptFile]) if (!isPlainWindowsPath(value)) throw new Error(`unsafe path for the update: ${value}`);
	return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptFile, '-Install', install, '-Staging', staging, '-Exe', EXE_NAME, '-Log', logFile];
}

module.exports = {
	RELEASE_BASE, DOWNLOAD_HOSTS, MAX_ZIP_BYTES, EXE_NAME, SWAP_SCRIPT,
	compareVersions, pickAsset, isAllowedDownloadUrl, download, signedMessage, verifySignature, installDirFrom,
	isPlainWindowsPath, checkUnpacked, sha256OfFile, swapArguments
};

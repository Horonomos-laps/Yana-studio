'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// The Mac in-app update of Yana Studio installed alone: the part that talks to VS Code and macOS. Checks: mac-update.js.

const vscode = require('vscode');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const update = require('./mac-update');
const { download } = require('./win-update');
const { words, readSignature } = require('./win-update-run');
const { activity } = require('../runtime');

const run = promisify(execFile);
const TOOL_TIMEOUT_MS = 10 * 60 * 1000;

let runningTurns = 0;
let busy = false;
activity.on('turns', count => { runningTurns = count; });

const writable = dir => fsp.access(dir, fs.constants.W_OK).then(() => true, () => false);

/** Downloads, checks and unpacks into a new folder next to the installed app. Returns that folder. */
async function prepare(asset, w, install) {
	const work = await fsp.mkdtemp(path.join(path.dirname(install), '.yana-update-'));
	try {
		await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: w.progress(asset.version), cancellable: false }, async progress => {
			const signatureBase64 = await readSignature(asset.signatureUrl); // first: no big download for a release that is not ours
			if (!update.verifySignature({ name: asset.name, sha256: asset.sha256, signatureBase64 })) throw new Error('the signature does not match');
			const zip = path.join(work, 'update.zip');
			let last = 0;
			await download({
				url: asset.url, dest: zip, size: asset.size, sha256: asset.sha256,
				onProgress: share => { const step = Math.floor(share * 100); if (step > last) { progress.report({ increment: step - last }); last = step; } }
			});
			progress.report({ message: w.unpacking });
			await run('/usr/bin/ditto', ['-x', '-k', zip, work], { timeout: TOOL_TIMEOUT_MS });
			await fsp.rm(zip);
			progress.report({ message: w.checking });
			const app = path.join(work, update.APP_NAME);
			const problem = await update.checkUnpacked(app, asset.version);
			if (problem) throw new Error(problem);
			await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app], { timeout: TOOL_TIMEOUT_MS }).catch(() => { throw new Error('the code seal of the new version is broken'); });
		});
		return work;
	} catch (error) {
		await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
		throw error;
	}
}

async function swapAndQuit(work, install) {
	const script = path.join(work, 'swap.sh');
	await fsp.writeFile(script, update.SWAP_SCRIPT, { mode: 0o700 });
	const log = path.join(os.homedir(), 'Library', 'Logs', 'Yana Studio update.log');
	await fsp.mkdir(path.dirname(log), { recursive: true });
	spawn('/bin/bash', [script, install, work, log], { detached: true, stdio: 'ignore', env: update.appEnvironment() }).unref();
	return vscode.commands.executeCommand('workbench.action.quit');
}

/** Offers a newer ide-v release. "Update and restart" only where the app can be replaced, otherwise the download page. */
async function offer(release, current, lang) {
	const w = words(lang);
	const asset = update.pickAsset({ tag_name: release.tag, assets: release.assets });
	const install = update.installFrom(vscode.env.appRoot);
	const canUpdate = Boolean(asset && install) && await writable(install) && await writable(path.dirname(install));
	const choice = await vscode.window.showInformationMessage(w.found(release.version, current), ...(canUpdate ? [w.now] : []), w.zip, w.later);
	if (choice === w.zip) return vscode.env.openExternal(vscode.Uri.parse(release.url));
	if (choice !== w.now || busy) return undefined;
	if (runningTurns > 0) return vscode.window.showWarningMessage(w.busy);
	busy = true;
	try {
		const work = await prepare(asset, w, install);
		const go = await vscode.window.showInformationMessage(w.ready(asset.version), w.restart, w.later);
		if (go === w.restart && runningTurns === 0) return await swapAndQuit(work, install);
		await fsp.rm(work, { recursive: true, force: true });
		return go === w.restart ? vscode.window.showWarningMessage(w.busy) : undefined;
	} catch (error) {
		console.warn(`[yana-agent] mac update stopped: ${error.message}`);
		const next = await vscode.window.showErrorMessage(w.failed(error.message), w.zip);
		return next === w.zip ? vscode.env.openExternal(vscode.Uri.parse(release.url)) : undefined;
	} finally {
		busy = false;
	}
}

module.exports = { offer };

'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// The Windows in-app update, the part that talks to VS Code and the operating system. The checks it relies on live
// in win-update.js (tested on any machine); this file only runs on Windows and cannot be tested elsewhere.

const vscode = require('vscode');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const update = require('./win-update');
const { activity } = require('../runtime');

const run = promisify(execFile);
const MAX_SIGNATURE_BYTES = 4096;
const EXTRACT_TIMEOUT_MS = 10 * 60 * 1000;

let runningTurns = 0;
activity.on('turns', count => { runningTurns = count; });

const TEXT = {
	en: {
		found: (version, current) => `Yana Studio ${version} is available (you have ${current}).`,
		now: 'Update and restart', zip: 'Download ZIP', notes: 'View Details', later: 'Later',
		busy: 'Yana is working on a task. Update when it has finished.',
		progress: version => `Downloading Yana Studio ${version}...`, checking: 'Checking the download...', unpacking: 'Unpacking...',
		ready: version => `Yana Studio ${version} is ready. Restart now to finish the update? Your work is saved by the editor.`,
		restart: 'Restart now', failed: reason => `The update did not go ahead: ${reason}. Nothing was changed. You can download the ZIP instead.`
	},
	vi: {
		found: (version, current) => `Đã có Yana Studio ${version} (anh đang dùng ${current}).`,
		now: 'Cập nhật và khởi động lại', zip: 'Tải file ZIP', notes: 'Xem chi tiết', later: 'Để sau',
		busy: 'Yana đang làm một việc. Hãy cập nhật khi việc đó xong.',
		progress: version => `Đang tải Yana Studio ${version}...`, checking: 'Đang kiểm tra file đã tải...', unpacking: 'Đang giải nén...',
		ready: version => `Yana Studio ${version} đã sẵn sàng. Khởi động lại ngay để hoàn tất cập nhật? Trình soạn thảo sẽ giữ lại công việc đang mở.`,
		restart: 'Khởi động lại', failed: reason => `Chưa cập nhật được: ${reason}. Không có gì bị thay đổi. Anh có thể tải file ZIP thay thế.`
	},
	ko: {
		found: (version, current) => `Yana Studio ${version} 새 버전이 있습니다 (현재 ${current}).`,
		now: '업데이트 후 다시 시작', zip: 'ZIP 다운로드', notes: '자세히 보기', later: '나중에',
		busy: 'Yana가 작업 중입니다. 작업이 끝난 뒤 업데이트하세요.',
		progress: version => `Yana Studio ${version} 다운로드 중...`, checking: '다운로드 확인 중...', unpacking: '압축 푸는 중...',
		ready: version => `Yana Studio ${version} 준비 완료. 지금 다시 시작하여 업데이트를 마칠까요?`,
		restart: '지금 다시 시작', failed: reason => `업데이트가 진행되지 않았습니다: ${reason}. 변경된 것은 없습니다. 대신 ZIP을 내려받을 수 있습니다.`
	}
};

const words = lang => TEXT[lang] || TEXT.en;
const system32 = file => path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', file);

async function writable(dir) {
	try {
		await fsp.access(dir, fs.constants.W_OK);
		await fsp.access(path.win32.dirname(dir), fs.constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

async function readSignature(url) {
	if (!update.isAllowedDownloadUrl(url)) throw new Error('the signature address is not allowed');
	const response = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Yana-Studio-Update' } });
	if (!response.ok || !update.isAllowedDownloadUrl(response.url || url)) throw new Error('the signature could not be fetched');
	const text = await response.text();
	if (text.length > MAX_SIGNATURE_BYTES) throw new Error('the signature file is too large');
	return text.trim();
}

function updatePublicKey() {
	try {
		return JSON.parse(fs.readFileSync(path.join(vscode.env.appRoot, 'product.json'), 'utf8')).yanaUpdatePublicKey || '';
	} catch {
		return '';
	}
}

/** Downloads, checks and unpacks the new version next to the install. Returns what the swap needs. */
async function prepare(asset, w, install) {
	const work = path.win32.join(process.env.LOCALAPPDATA || path.win32.join(require('node:os').homedir(), 'AppData', 'Local'), 'Yana', 'updates');
	await fsp.rm(work, { recursive: true, force: true });
	await fsp.mkdir(work, { recursive: true });
	const staging = `${install}.new`;
	await fsp.rm(staging, { recursive: true, force: true });
	const zipFile = path.win32.join(work, asset.name);

	await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: w.progress(asset.version), cancellable: false }, async progress => {
		let last = 0;
		await update.download({
			url: asset.url, dest: zipFile, size: asset.size, sha256: asset.sha256,
			onProgress: share => { const step = Math.floor(share * 100); if (step > last) { progress.report({ increment: step - last }); last = step; } }
		});
		progress.report({ message: w.checking });
		const key = updatePublicKey();
		if (key) {
			if (!asset.signatureUrl) throw new Error('this release has no signature');
			const ok = update.verifySignature({ name: asset.name, sha256: asset.sha256, signatureBase64: await readSignature(asset.signatureUrl), publicKey: key });
			if (!ok) throw new Error('the signature does not match');
		}
		progress.report({ message: w.unpacking });
		await fsp.mkdir(staging, { recursive: true });
		await run(system32('tar.exe'), ['-xf', zipFile, '-C', staging], { timeout: EXTRACT_TIMEOUT_MS, windowsHide: true });
		const problem = await update.checkUnpacked(staging, asset.version);
		if (problem) throw new Error(problem);
	}).then(undefined, async error => {
		await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
		throw error;
	});
	return { work, staging };
}

function swapAndQuit({ work, staging }, install) {
	const scriptFile = path.win32.join(work, 'swap.ps1');
	fs.writeFileSync(scriptFile, update.SWAP_SCRIPT, 'utf8');
	const args = update.swapArguments({ install, staging, logFile: path.win32.join(work, 'update.log'), scriptFile });
	const powershell = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
	spawn(powershell, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
	return vscode.commands.executeCommand('workbench.action.quit');
}

/**
 * Called when a newer win-v release exists. `release` is { tag, version, url, assets }; `current` the running version.
 * Offers "Update and restart" when the install folder is ours to change, otherwise only the ZIP.
 */
async function offer(release, current, lang) {
	const w = words(lang);
	const asset = update.pickAsset({ tag_name: release.tag, assets: release.assets });
	const install = update.installDirFrom(vscode.env.appRoot, process.execPath);
	const canUpdate = Boolean(asset) && Boolean(install) && update.isPlainWindowsPath(install) && update.isPlainWindowsPath(`${install}.new`) && await writable(install);
	const choice = await vscode.window.showInformationMessage(w.found(release.version, current), ...(canUpdate ? [w.now] : []), w.zip, w.notes, w.later);
	if (choice === w.zip || choice === w.notes) {
		vscode.env.openExternal(vscode.Uri.parse(release.url));
		return;
	}
	if (choice !== w.now) return;
	if (runningTurns > 0) {
		vscode.window.showWarningMessage(w.busy);
		return;
	}
	let staged;
	try {
		staged = await prepare(asset, w, install);
	} catch (error) {
		console.warn(`[yana-agent] windows update stopped: ${error.message}`);
		const next = await vscode.window.showErrorMessage(w.failed(error.message), w.zip);
		if (next === w.zip) vscode.env.openExternal(vscode.Uri.parse(release.url));
		return;
	}
	const go = await vscode.window.showInformationMessage(w.ready(asset.version), w.restart, w.later);
	if (go !== w.restart) return;
	if (runningTurns > 0) {
		vscode.window.showWarningMessage(w.busy);
		return;
	}
	try {
		await swapAndQuit(staged, install);
	} catch (error) {
		vscode.window.showErrorMessage(w.failed(error.message));
	}
}

module.exports = { offer, words, readSignature };

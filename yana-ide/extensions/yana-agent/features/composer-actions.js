'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// What the composer's + menu asks the editor to do: add a project file, take a screenshot, open tools.

const vscode = require('vscode');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const MAX_PICKED = 8; // the composer holds at most this many attachments
const SHOT_TIMEOUT_MS = 120_000; // time to drag a selection before giving up

async function addProjectFiles(attach) {
	const folder = vscode.workspace.workspaceFolders?.[0];
	const picked = await vscode.window.showOpenDialog({
		canSelectMany: true,
		defaultUri: folder?.uri,
		openLabel: 'Add to chat'
	});
	for (const uri of (picked || []).slice(0, MAX_PICKED)) await attach(uri.toString());
}

// Interactive selection; macOS only. Pressing Escape leaves no file, which is not an error.
async function screenshot(attach) {
	if (process.platform !== 'darwin') return vscode.window.showInformationMessage('Screenshot is available on macOS only.');
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yana-shot-'));
	const file = path.join(dir, 'screenshot.png');
	try {
		await new Promise(resolve => execFile('/usr/sbin/screencapture', ['-i', '-x', file], { timeout: SHOT_TIMEOUT_MS }, error => {
			if (error) console.warn('screencapture failed:', error.message);
			resolve();
		}));
		if (await fs.stat(file).then(() => true, () => false)) await attach(vscode.Uri.file(file).toString());
	} finally {
		await fs.rm(dir, { recursive: true, force: true });
	}
}

const COMMANDS = {
	openFolder: 'workbench.action.files.openFolder',
	openTerminal: 'workbench.action.terminal.new',
	openBrowser: 'simpleBrowser.show'
};

/** Returns true when the message belongs to the + menu. */
function handle(type, attach) {
	const run = type === 'addProjectFiles' ? () => addProjectFiles(attach)
		: type === 'screenshot' ? () => screenshot(attach)
			: Object.hasOwn(COMMANDS, type) ? () => vscode.commands.executeCommand(COMMANDS[type])
				: undefined;
	if (!run) return false;
	Promise.resolve(run()).catch(error => vscode.window.showErrorMessage(`Yana: ${error.message}`));
	return true;
}

module.exports = { handle, COMMANDS };

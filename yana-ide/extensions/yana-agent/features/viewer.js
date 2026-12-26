'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// File viewer: images, video, audio, CSV/TSV/JSONL tables and font specimens in a tab.
// No local web server: media is served by the webview itself from the file's own folder (localResourceRoots), nothing else.

const vscode = require('vscode');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const kinds = require('./viewer-kinds');

const VIEW_TYPE = 'yana.viewer';

function html(webview, media, kind, source, name) {
	const nonce = crypto.randomBytes(16).toString('base64');
	const uri = file => webview.asWebviewUri(vscode.Uri.joinPath(media, file));
	const attr = text => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
	const csp = `default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:; media-src ${webview.cspSource}; font-src ${webview.cspSource};`;
	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('viewer.css')}"><title>${attr(name)}</title></head>
<body data-kind="${kind}" data-src="${attr(source)}" data-name="${attr(name)}"><div id="app"></div><script nonce="${nonce}" src="${uri('table-parse.js')}"></script><script nonce="${nonce}" src="${uri('viewer.js')}"></script></body></html>`;
}

async function open(context, target) {
	const uri = target instanceof vscode.Uri ? target : vscode.window.activeTextEditor?.document.uri;
	if (!uri || uri.scheme !== 'file') {
		vscode.window.showInformationMessage('Yana viewer: choose a file in the Explorer first.');
		return;
	}
	const stat = await fs.stat(uri.fsPath).catch(() => undefined);
	if (!stat?.isFile()) {
		vscode.window.showWarningMessage('Yana viewer: that file is not available.');
		return;
	}
	const real = await fs.realpath(uri.fsPath).catch(() => uri.fsPath); // a link must not smuggle in a credential file
	const reason = kinds.refusal(real, stat.size) || kinds.refusal(uri.fsPath, stat.size);
	if (reason) {
		vscode.window.showWarningMessage(`Yana viewer: ${reason}`);
		return;
	}
	const kind = kinds.kindOf(uri.fsPath);
	const media = vscode.Uri.joinPath(context.extensionUri, 'media');
	const folder = vscode.Uri.file(path.dirname(real));
	const panel = vscode.window.createWebviewPanel(VIEW_TYPE, path.basename(uri.fsPath), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
		{ enableScripts: true, localResourceRoots: [media, folder] });
	panel.iconPath = vscode.Uri.joinPath(media, 'yana-emblem.svg');
	const source = kind === 'table' ? '' : String(panel.webview.asWebviewUri(vscode.Uri.file(real)));
	panel.webview.html = html(panel.webview, media, kind, source, path.basename(uri.fsPath));
	panel.webview.onDidReceiveMessage(async message => {
		if (message?.type !== 'ready' || kind !== 'table') return;
		try {
			panel.webview.postMessage({ type: 'table', extension: kinds.extensionOf(uri.fsPath), text: await fs.readFile(real, 'utf8') });
		} catch (error) {
			panel.webview.postMessage({ type: 'error', message: error.message });
		}
	});
}

function canView(filePath) {
	return Boolean(filePath) && !kinds.refusal(filePath, 0);
}

function activate(context) {
	context.subscriptions.push(vscode.commands.registerCommand('yana.viewer.open', target => open(context, target).catch(error => vscode.window.showErrorMessage(`Yana viewer: ${error.message}`))));
}

module.exports = { activate, open, canView };

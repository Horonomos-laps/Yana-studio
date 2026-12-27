'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// The effect switches (Settings > Appearance > Effects). Saver mode overrides all of them.

const { EventEmitter } = require('node:events');
const vscode = require('vscode');
const settings = require('./effect-options');

const changes = new EventEmitter(); // 'change' fires when the options changed for a reason other than a setting
let onBattery = false;

const reader = () => {
	const cfg = vscode.workspace.getConfiguration('yana');
	return (key, fallback) => cfg.get(key, fallback);
};

function options() {
	const get = reader();
	const pick = (key, allowed, fallback) => { const value = get(key, fallback); return allowed.includes(value) ? value : fallback; };
	return {
		...settings.read(get, onBattery),
		radius: pick('look.radius', ['sharp', 'default', 'round'], 'default'),
		codeFont: pick('look.codeFont', ['editor', 'system', 'sf-mono', 'jetbrains', 'fira'], 'editor'),
		ligatures: get('look.ligatures', false) === true,
	};
}

/** The workbench reports the power source; it only matters when automatic saver is on. */
function setOnBattery(value) {
	if (typeof value !== 'boolean' || value === onBattery) return;
	onBattery = value;
	if (settings.raw(reader()).autoSaver) changes.emit('change');
}

// Writes only what differs, because every write makes all Yana pages refresh.
async function write(entries) {
	const cfg = vscode.workspace.getConfiguration('yana');
	for (const [key, value] of entries) {
		if (cfg.inspect(key)?.globalValue !== value) await cfg.update(key, value, vscode.ConfigurationTarget.Global);
	}
}

const applyPreset = name => write(settings.presetChanges(name));
const reset = group => write(settings.resetChanges(group));

const escapeAttribute = text => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * Gives a finished page HTML the shared look: the background, the cards rising in, the colour wordmark styles.
 * The page itself needs no change: its <body> gets the switches, its <head> the stylesheet, and the scripts follow.
 * The page's Content-Security-Policy must already allow scripts with `nonce` and styles from the extension.
 */
function dress(html, webview, media) {
	const nonce = /script-src 'nonce-([^']+)'/.exec(html)?.[1];
	if (!nonce) return html; // a page without a script nonce cannot take extra scripts: leave it as it is
	try {
		const uri = name => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
		const scripts = ['vendor/obsidian-prism/ripple-core.js', 'horizon.js', 'fx-backdrop.js']
			.map(name => `<script nonce="${nonce}" src="${uri(name)}"></script>`).join('');
		return html
			.replace('</head>', `<link rel="stylesheet" href="${uri('fx.css')}"></head>`)
			.replace(/<body(?=[\s>])/, `<body data-fx="${escapeAttribute(JSON.stringify(options()))}"`)
			.replace('</body>', `${scripts}</body>`);
	} catch (error) {
		console.warn('page effects skipped:', error.message); // decoration must never stop a page from opening
		return html;
	}
}

module.exports = { options, dress, changes, setOnBattery, applyPreset, reset, raw: () => settings.raw(reader()), limits: settings.NUMBERS };

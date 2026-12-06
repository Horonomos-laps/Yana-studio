'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// The effect switches (Settings > Appearance > Effects). Saver mode overrides all of them.

const vscode = require('vscode');

function options() {
	const cfg = vscode.workspace.getConfiguration('yana');
	const saver = cfg.get('effects.saver', false);
	const on = name => !saver && cfg.get(`effects.${name}`, true);
	const accent = cfg.get('effects.accent', 'cobalt');
	const pick = (key, allowed, fallback) => { const value = cfg.get(key, fallback); return allowed.includes(value) ? value : fallback; };
	return { saver, companionSpecies: cfg.get('companion.species', 'rabbit') === 'crab' ? 'crab' : 'rabbit', rim: cfg.get('effects.rim', true) !== false, radius: pick('look.radius', ['sharp', 'default', 'round'], 'default'), codeFont: pick('look.codeFont', ['editor', 'system', 'sf-mono', 'jetbrains', 'fira'], 'editor'), ligatures: cfg.get('look.ligatures', false) === true, glowStrength: pick('effects.glowStrength', ['low', 'normal', 'high'], 'normal'), motion: saver ? 'off' : pick('effects.motion', ['full', 'calm', 'off'], 'full'), accent: ['cobalt', 'amber', 'mono', 'iris', 'follow'].includes(accent) ? accent : 'cobalt', glow: on('glow'), characters: on('characters'), ripples: on('ripples'), wordmark: on('wordmark'), companion: !saver && cfg.get('companion', true) };
}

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

module.exports = { options, dress };

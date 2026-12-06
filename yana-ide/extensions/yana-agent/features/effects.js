'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// The effect switches (Settings > Appearance > Effects). Saver mode overrides all of them.

const vscode = require('vscode');

function options() {
	const cfg = vscode.workspace.getConfiguration('yana');
	const saver = cfg.get('effects.saver', false);
	const on = name => !saver && cfg.get(`effects.${name}`, true);
	return { glow: on('glow'), characters: on('characters'), ripples: on('ripples'), wordmark: on('wordmark'), companion: !saver && cfg.get('companion', true) };
}

module.exports = { options };

'use strict';
// The four palette themes must exist, be registered, and keep text readable (WCAG AA, 4.5:1).
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ext = path.join(__dirname, '..', 'extensions', 'yana-theme');
const registered = JSON.parse(fs.readFileSync(path.join(ext, 'package.json'), 'utf8')).contributes.themes;

function luminance(hex) {
	const channels = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
	return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

const PAIRS = [['editor.foreground', 'editor.background'], ['sideBar.foreground', 'sideBar.background'], ['button.foreground', 'button.background']];

for (const name of ['Yana Obsidian', 'Yana Charcoal', 'Yana Crystal', 'Yana Alabaster']) {
	const entry = registered.find(theme => theme.id === name);
	assert.ok(entry, `${name} is registered`);
	const { colors } = JSON.parse(fs.readFileSync(path.join(ext, entry.path), 'utf8'));
	for (const [front, back] of PAIRS) {
		if (!colors[front] || !colors[back]) continue;
		const value = ratio(colors[front], colors[back]);
		assert.ok(value >= 4.5, `${name}: ${front} on ${back} is ${value.toFixed(2)}:1`);
	}
	assert.ok(colors['editor.background'] && colors['editor.foreground'], `${name} sets the editor colours`);
}
console.log('prism-themes: PASS');

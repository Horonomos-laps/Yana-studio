// SPDX-License-Identifier: GPL-3.0-only
// Four editor themes using the palettes of Obsidian Prism (c) 2026 RMvdesi, GPL-3.0
// (https://github.com/RMvdesi/obsidian-prism, vendor/omni-viewer/workbench-page.mjs, commit f9294d6).
// Adapted by Yana on 2026-12-05: the colours are mapped onto the structure of Yana Dark / Yana Light.
// Run: node yana-ide/scripts/build-prism-themes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const themes = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'extensions', 'yana-theme', 'themes');
const read = name => JSON.parse(fs.readFileSync(path.join(themes, name), 'utf8'));

const PALETTES = [
	{ file: 'yana-obsidian', name: 'Yana Obsidian', type: 'dark', side: '#09090b', bg: '#0e0e11', surface: '#121318', panel: '#171820', elevated: '#1d1e28', border: '#272832', borderStrong: '#363744', fg: '#f2f2f5', fg2: '#c4c4ce', muted: '#8a8a98', accent: '#669df6', ink: '#8ab4f8', onAccent: '#0b0d13' },
	{ file: 'yana-charcoal', name: 'Yana Charcoal', type: 'dark', side: '#10100f', bg: '#141413', surface: '#1b1a18', panel: '#22201d', elevated: '#292623', border: '#2e2c28', borderStrong: '#403d37', fg: '#f2efe9', fg2: '#cec8bc', muted: '#a39e93', accent: '#d97757', ink: '#ee9b7e', onAccent: '#14120e' },
	{ file: 'yana-crystal', name: 'Yana Crystal', type: 'light', side: '#e8eef6', bg: '#f4f7fb', surface: '#ffffff', panel: '#eef3fa', elevated: '#e5ecf6', border: '#d5dce6', borderStrong: '#c0c9d6', fg: '#0f172a', fg2: '#334155', muted: '#516076', accent: '#2563eb', ink: '#1d4ed8', onAccent: '#ffffff' },
	{ file: 'yana-alabaster', name: 'Yana Alabaster', type: 'light', side: '#ebe6dc', bg: '#f6f4ee', surface: '#ffffff', panel: '#efece3', elevated: '#e6e1d5', border: '#dbd5c8', borderStrong: '#c8c1b2', fg: '#1c1814', fg2: '#3f3830', muted: '#5f564b', accent: '#b8532f', ink: '#9a3412', onAccent: '#ffffff' }
];

// Which role each colour of the base theme plays. Colours not listed (status greens, reds, ambers) stay.
const ROLES = {
	dark: { '#0c0e12': 'side', '#12151c': 'bg', '#161a22': 'panel', '#1a1e27': 'surface', '#1c212c': 'elevated', '#1e222b': 'elevated', '#252a36': 'border', '#3a3f4c': 'borderStrong', '#4b5160': 'borderStrong', '#5c6270': 'muted', '#64748b': 'muted', '#7c8698': 'muted', '#94a3b8': 'muted', '#c3c6d7': 'fg2', '#e2e2e8': 'fg', '#f8fafc': 'fg', '#4f80ff': 'accent', '#3461d6': 'accent', '#3d6ae0': 'accent', '#6690ff': 'ink', '#7aa0ff': 'ink', '#b4c5ff': 'ink' },
	light: { '#f0f0f0': 'panel', '#ffffff': 'surface', '#f5f5f5': 'panel', '#e8e8e8': 'elevated', '#e0e0e0': 'elevated', '#d9d9d9': 'border', '#bfbfbf': 'borderStrong', '#a6a6a6': 'borderStrong', '#8c8c8c': 'muted', '#6e6e6e': 'muted', '#595959': 'muted', '#3a3a3a': 'fg2', '#141414': 'fg', '#1470f0': 'accent', '#0f62dc': 'accent', '#4096ff': 'ink', '#0958d9': 'ink' }
};

export function recolour(value, palette) {
	if (typeof value !== 'string' || !value.startsWith('#')) return value;
	const role = ROLES[palette.type][value.slice(0, 7).toLowerCase()];
	return role ? palette[role] + value.slice(7) : value;
}

export function build(palette) {
	const base = read(palette.type === 'dark' ? 'yana-dark-color-theme.json' : 'yana-light-color-theme.json');
	const colors = Object.fromEntries(Object.entries(base.colors).map(([key, value]) => [key, recolour(value, palette)]));
	for (const key of ['sideBar.background', 'activityBar.background', 'titleBar.activeBackground', 'statusBar.background']) colors[key] = palette.side;
	colors['editor.background'] = palette.bg;
	colors['button.foreground'] = palette.onAccent;
	colors['activityBarBadge.foreground'] = palette.onAccent;
	return {
		...base,
		name: palette.name,
		colors,
		tokenColors: base.tokenColors.map(token => ({ ...token, settings: Object.fromEntries(Object.entries(token.settings).map(([key, value]) => [key, recolour(value, palette)])) }))
	};
}

for (const palette of PALETTES) {
	fs.writeFileSync(path.join(themes, `${palette.file}-color-theme.json`), JSON.stringify(build(palette), null, '\t') + '\n');
}

const manifestFile = path.join(themes, '..', 'package.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
for (const palette of PALETTES) {
	if (manifest.contributes.themes.some(theme => theme.id === palette.name)) continue;
	manifest.contributes.themes.push({ id: palette.name, label: palette.name, uiTheme: palette.type === 'dark' ? 'vs-dark' : 'vs', path: `./themes/${palette.file}-color-theme.json` });
}
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, '\t') + '\n');
console.log('built', PALETTES.map(palette => palette.name).join(', '));

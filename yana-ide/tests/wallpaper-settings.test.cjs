'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const updates = [];
const load = Module._load;
Module._load = (name, ...rest) => name === 'vscode'
	? { ConfigurationTarget: { Global: 1 }, workspace: { getConfiguration: () => ({ get: (_key, fallback) => fallback, update: async (key, value) => updates.push([key, value]) }) } }
	: load(name, ...rest);
const wallpaper = require('../extensions/yana-agent/features/wallpaper-settings');
const { cells } = require('../extensions/yana-agent/media/companion-props');

test('limits match the workbench', async () => {
	const core = await import(path.join(__dirname, '../workbench/yanaWallpaper/browser/options.ts'));
	const bare = Object.fromEntries(Object.entries(wallpaper.NUMBERS).map(([key, { min, max, fallback }]) => [key, { min, max, fallback }]));
	assert.deepStrictEqual(bare, { ...core.WALLPAPER_NUMBERS });
	assert.deepStrictEqual(Object.values(wallpaper.CHOICES).map(choice => choice.allowed), [core.FRAME_RATES, core.RENDER_QUALITIES, core.FITS, core.POSITIONS]);
	assert.deepStrictEqual([wallpaper.AREAS, wallpaper.MAX_AREA_VISIBILITY], [core.WALLPAPER_AREAS, core.MAX_AREA_VISIBILITY]);
});
test('only valid values are written', async () => {
	for (const [key, value] of [['speed', 9], ['speed', '1'], ['frameRate', 24], ['fit', 'x'], ['areas', { other: 1 }], ['areas', { editor: 81 }], ['areas', []], ['constructor', 1], ['file', '/x.png']]) {
		await assert.rejects(wallpaper.set(key, value), `${key}`);
	}
	await wallpaper.set('areas', { editor: 0 });
	assert.deepStrictEqual(updates, [['wallpaper.areas', { editor: 0 }]]);
});
test('the cat is a complete drawing', () => {
	assert.ok(cells('cat').length > 50);
	assert.ok(cells('cat').every(cell => cell.color && cell.x < 14 && cell.y < 9));
});

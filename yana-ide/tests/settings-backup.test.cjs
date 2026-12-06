'use strict';
// settings-backup: what is saved, what a restore may apply, and what it refuses.
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) { return request === 'vscode' ? 'vscode' : origResolve.call(this, request, ...rest); };
require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: {} };
const { declared, collect, validate } = require(path.join(__dirname, '../extensions/yana-agent/features/settings-backup.js'));

const pkg = { contributes: { configuration: { properties: {
	'yana.look.radius': { type: 'string', enum: ['sharp', 'default', 'round'] },
	'yana.look.ligatures': { type: 'boolean' },
	'yana.usage.limit': { type: 'number', minimum: 0 },
	'yana.apiKey': { type: 'string' },
	'yana.provider.token': { type: 'string' },
	'other.setting': { type: 'string' },
} } } };
const schemas = declared(pkg);
assert.deepStrictEqual(Object.keys(schemas), ['yana.look.radius', 'yana.look.ligatures', 'yana.usage.limit'], 'only yana.* settings, and none that look like secrets');

const saved = collect(key => (key === 'yana.look.radius' ? { globalValue: 'round' } : key === 'yana.look.ligatures' ? { globalValue: false } : {}), schemas);
assert.deepStrictEqual(saved, { format: 'yana-settings', version: 1, settings: { 'yana.look.radius': 'round', 'yana.look.ligatures': false } }, 'only values the user changed; false is kept');

const ok = validate(saved, schemas);
assert.deepStrictEqual(ok.accepted, saved.settings);
assert.strictEqual(ok.refused.length, 0);

const mixed = validate({ format: 'yana-settings', version: 1, settings: { 'yana.look.radius': 'huge', 'yana.look.ligatures': true, 'yana.apiKey': 'sk-x', 'yana.usage.limit': -5, 'editor.fontSize': 99, '__proto__': 1 } }, schemas);
assert.deepStrictEqual(mixed.accepted, { 'yana.look.ligatures': true }, 'bad enum, secret, negative minimum and foreign keys are refused');
assert.strictEqual(mixed.refused.length, 4, 'four refused');

for (const bad of [null, [], { format: 'other', version: 1, settings: {} }, { format: 'yana-settings', version: 2, settings: {} }, { format: 'yana-settings', version: 1, settings: [] }, { format: 'yana-settings', version: 1 }]) {
	assert.throws(() => validate(bad, schemas), 'rejects a file that is not a backup');
}
console.log('settings-backup: PASS');

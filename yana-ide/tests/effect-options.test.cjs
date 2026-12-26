'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { ALL_KEYS, NUMBERS, read, presetChanges, resetChanges } = require('../extensions/yana-agent/features/effect-options');
const manifest = require('../extensions/yana-agent/package.json');

const reader = values => (key, fallback) => key in values ? values[key] : fallback;
const configuration = [].concat(manifest.contributes.configuration);
const properties = Object.assign({}, ...configuration.map(entry => entry.properties));

test('defaults keep the look Yana had before', () => {
	const fx = read(reader({}));
	assert.deepStrictEqual([fx.glow, fx.saver, fx.glowBrightness, fx.glowHeight, fx.rimWidth, fx.frameRate, fx.companionSide], [true, false, null, 55, 1.5, null, 'right']);
});
test('bad values fall back or are clamped', () => {
	const fx = read(reader({ 'effects.glowHeight': 999, 'effects.rimWidth': 'x', 'effects.rimPalette': 'url(x)', 'effects.color': 'red;}', 'effects.glow': 'no' }));
	assert.deepStrictEqual([fx.glowHeight, fx.rimWidth, fx.rimPalette, fx.color, fx.glow], [80, 1.5, 'rainbow', '#5b8cff', true]);
});
test('saver mode, and automatic saver only on battery', () => {
	assert.strictEqual(read(reader({ 'effects.saver': true })).motion, 'off');
	const auto = reader({ 'effects.autoSaver': true });
	assert.deepStrictEqual([read(auto, false).glow, read(auto, true).glow, read(reader({}), true).glow], [true, false, true]);
});
test('presets restore what another preset changed and keep colours', () => {
	const balanced = new Map(presetChanges('balanced'));
	for (const [key, value] of presetChanges('shimmer')) if (value !== undefined) assert.ok(balanced.has(key) && balanced.get(key) === undefined, key);
	assert.ok(!balanced.has('effects.color'));
	assert.throws(() => presetChanges('__proto__'));
	assert.throws(() => resetChanges('constructor'));
});
test('every key is declared in package.json with the same limits and default', () => {
	for (const key of ALL_KEYS) assert.ok(properties[`yana.${key}`], key);
	for (const [name, option] of Object.entries(NUMBERS)) {
		const declared = properties[`yana.effects.${name}`];
		assert.deepStrictEqual([declared.minimum, declared.maximum, declared.default], [option.min, option.max, option.fallback], name);
	}
});

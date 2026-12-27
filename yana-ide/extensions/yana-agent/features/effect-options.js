'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// Limits, defaults, presets and safe reading of the effect settings. No vscode here, so it can be tested on its own.

// `null` as a fallback means "not set": the older preset (glowStrength, motion) decides.
const NUMBERS = Object.freeze({
	glowBrightness: { min: 0, max: 150, step: 5, fallback: null, unit: '%' },
	glowHeight: { min: 20, max: 80, step: 5, fallback: 55, unit: '%' },
	glowHue: { min: 0, max: 360, step: 5, fallback: 0, unit: '°' },
	glowSpeed: { min: 0.25, max: 3, step: 0.25, fallback: 1, unit: '×' },
	characterOpacity: { min: 10, max: 100, step: 5, fallback: 100, unit: '%' },
	characterSize: { min: 60, max: 200, step: 10, fallback: 100, unit: '%' },
	characterSpeed: { min: 0.25, max: 3, step: 0.25, fallback: 1, unit: '×' },
	rippleSize: { min: 50, max: 250, step: 10, fallback: 100, unit: '%' },
	rippleSpeed: { min: 0.25, max: 3, step: 0.25, fallback: 1, unit: '×' },
	rippleStrength: { min: 25, max: 200, step: 5, fallback: 100, unit: '%' },
	wordmarkSpeed: { min: 0.25, max: 3, step: 0.25, fallback: 1, unit: '×' },
	rimWidth: { min: 1, max: 5, step: 0.5, fallback: 1.5, unit: 'px' },
	rimSpeed: { min: 0.25, max: 3, step: 0.25, fallback: 1, unit: '×' },
	companionSize: { min: 60, max: 200, step: 10, fallback: 100, unit: '%' },
	frameRate: { min: 10, max: 60, step: 1, fallback: null, unit: 'fps' },
});

const PALETTES = ['rainbow', 'accent', 'custom'];
const CHOICES = Object.freeze({
	glowStrength: { allowed: ['low', 'normal', 'high'], fallback: 'normal' },
	motion: { allowed: ['full', 'calm', 'off'], fallback: 'full' },
	accent: { allowed: ['cobalt', 'amber', 'mono', 'iris', 'follow'], fallback: 'cobalt' },
	wordmarkPalette: { allowed: PALETTES, fallback: 'rainbow' },
	rimPalette: { allowed: PALETTES, fallback: 'rainbow' },
	companionSide: { allowed: ['left', 'center', 'right'], fallback: 'right' },
	companionEnergy: { allowed: ['quiet', 'normal', 'lively'], fallback: 'normal' },
});

const SWITCHES = Object.freeze({ saver: false, autoSaver: false, glow: true, characters: true, ripples: true, wordmark: true, rim: true, rimAlways: false });
const SPECIES = Object.freeze(['rabbit', 'crab', 'cat']);
const DEFAULT_COLOR = '#5b8cff';
const COLOR = /^#[0-9a-f]{6}$/i;

// The settings one "restore defaults" button puts back. `companion` and `companion.species` live outside yana.effects.
const GROUPS = Object.freeze({
	glow: ['effects.glow', 'effects.glowStrength', 'effects.glowBrightness', 'effects.glowHeight', 'effects.glowHue', 'effects.glowSpeed'],
	characters: ['effects.characters', 'effects.characterOpacity', 'effects.characterSize', 'effects.characterSpeed'],
	ripples: ['effects.ripples', 'effects.rippleSize', 'effects.rippleSpeed', 'effects.rippleStrength'],
	wordmark: ['effects.wordmark', 'effects.wordmarkSpeed', 'effects.wordmarkPalette'],
	rim: ['effects.rim', 'effects.rimWidth', 'effects.rimSpeed', 'effects.rimPalette', 'effects.rimAlways'],
	companion: ['companion', 'companion.species', 'effects.companionSize', 'effects.companionSide', 'effects.companionEnergy'],
	general: ['effects.saver', 'effects.autoSaver', 'effects.motion', 'effects.frameRate', 'effects.accent', 'effects.color'],
});
const ALL_KEYS = Object.freeze(Object.values(GROUPS).flat());

// A preset says what differs from the defaults; colours, the pet and its place stay as the user chose them.
const KEPT_BY_PRESETS = new Set(['effects.accent', 'effects.color', 'effects.wordmarkPalette', 'effects.rimPalette', 'effects.glowHue', 'effects.autoSaver', 'companion.species', 'effects.companionSide', 'effects.companionSize']);
const PRESETS = Object.freeze({
	minimal: { 'effects.glowBrightness': 40, 'effects.characters': false, 'effects.ripples': false, 'effects.wordmark': false, 'effects.rim': false, 'effects.motion': 'calm', companion: false },
	balanced: {},
	shimmer: { 'effects.glowBrightness': 130, 'effects.glowHeight': 70, 'effects.rippleStrength': 150, 'effects.rippleSize': 140, 'effects.wordmarkSpeed': 1.5, 'effects.rimWidth': 2.5, 'effects.rimAlways': true, 'effects.companionEnergy': 'lively' },
});

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function readNumber(value, option) {
	if (typeof value !== 'number' || !Number.isFinite(value)) return option.fallback;
	return Math.min(option.max, Math.max(option.min, value));
}

/** Every effect option as the user set it, from a `get(key, fallback)` reader. */
function raw(get) {
	const result = {};
	for (const [name, fallback] of Object.entries(SWITCHES)) result[name] = get(`effects.${name}`, fallback) === !fallback ? !fallback : fallback;
	for (const [name, option] of Object.entries(NUMBERS)) result[name] = readNumber(get(`effects.${name}`, option.fallback), option);
	for (const [name, { allowed, fallback }] of Object.entries(CHOICES)) {
		const value = get(`effects.${name}`, fallback);
		result[name] = allowed.includes(value) ? value : fallback;
	}
	const color = get('effects.color', DEFAULT_COLOR);
	result.color = COLOR.test(color) ? color : DEFAULT_COLOR;
	result.companion = get('companion', true) !== false;
	const species = get('companion.species', SPECIES[0]);
	result.companionSpecies = SPECIES.includes(species) ? species : SPECIES[0];
	return result;
}

/** What the pages draw: like raw(), with saver mode applied. `onBattery` turns saver on when the user asked for that. */
function read(get, onBattery = false) {
	const result = raw(get);
	if (result.saver || (result.autoSaver && onBattery)) {
		Object.assign(result, { saver: true, glow: false, characters: false, ripples: false, wordmark: false, companion: false, motion: 'off' });
	}
	return result;
}

/** The value each key should get for a preset; `undefined` means "back to the default". */
function presetChanges(name) {
	if (!own(PRESETS, name)) throw new Error('Unknown effects preset');
	const wanted = PRESETS[name];
	return ALL_KEYS.filter(key => !KEPT_BY_PRESETS.has(key)).map(key => [key, wanted[key]]);
}

function resetChanges(group) {
	if (group !== 'all' && !own(GROUPS, group)) throw new Error('Unknown effects group');
	return (group === 'all' ? ALL_KEYS : GROUPS[group]).map(key => [key, undefined]);
}

module.exports = { NUMBERS, CHOICES, SWITCHES, GROUPS, ALL_KEYS, PRESETS, DEFAULT_COLOR, SPECIES, raw, read, readNumber, presetChanges, resetChanges };

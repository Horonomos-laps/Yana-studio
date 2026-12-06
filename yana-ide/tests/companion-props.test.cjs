'use strict';
// media/companion-props.js: the eleven pixel props.
const assert = require('node:assert');
const path = require('node:path');
const props = require(path.join(__dirname, '../extensions/yana-agent/media/companion-props.js'));

assert.strictEqual(Object.keys(props.SPRITES).length, 14, 'fourteen props');
assert.strictEqual(props.DAY.length, 7);
assert.strictEqual(props.NIGHT.length, 7);
assert.deepStrictEqual([...props.DAY, ...props.NIGHT].sort(), Object.keys(props.SPRITES).sort(), 'every prop belongs to day or night');
for (const [name, sprite] of Object.entries(props.SPRITES)) {
	assert.ok([7, 11].includes(sprite.rows.length), `${name}: a 7x7 or 11x11 grid`);
	for (const row of sprite.rows) {
		assert.strictEqual(row.length, sprite.rows.length, `${name}: rows are as wide as the grid is tall`);
		for (const letter of row) assert.ok(letter === '.' || sprite.colors[letter], `${name}: letter ${letter} has a colour`);
	}
	assert.ok(props.cells(name).length >= 8, `${name}: draws something`);
	for (const color of Object.values(sprite.colors)) assert.match(color, /^#[0-9a-f]{6}$/i, `${name}: colour is a hex value`);
}
assert.deepStrictEqual(props.cells('nothing'), [], 'an unknown name draws nothing');

let seed = 0;
const stepped = () => { seed = (seed + 0.37) % 1; return seed; };
for (const dark of [true, false]) {
	const chosen = props.pick(dark, 3, stepped);
	assert.strictEqual(chosen.length, 3);
	assert.strictEqual(new Set(chosen).size, 3, 'no prop twice');
	assert.ok(chosen.every(name => (dark ? props.NIGHT : props.DAY).includes(name)), 'from the right set');
}
assert.strictEqual(props.pick(false, 99).length, props.DAY.length, 'never more than the set holds');
assert.deepStrictEqual(props.pick(true, 0), []);
console.log('companion-props: PASS');

// the crab companion: an original 14x9 drawing
const crab = props.CREATURES.crab;
assert.strictEqual(crab.rows.length, 9, 'crab: 9 rows');
for (const row of crab.rows) {
	assert.strictEqual(row.length, 14, 'crab: rows are 14 wide');
	assert.strictEqual(row, [...row].reverse().join(''), 'crab: drawn symmetric: ' + row);
	for (const letter of row) assert.ok(letter === '.' || crab.colors[letter], 'crab: letter ' + letter + ' has a colour');
}
assert.ok(props.cells('crab').length > 60, 'crab draws a body');
assert.ok(!Object.keys(props.SPRITES).includes('crab'), 'the crab is a companion, not one of the props');
console.log('companion-props: crab PASS');

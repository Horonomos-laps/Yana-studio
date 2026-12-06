'use strict';
// media/companion-props.js: the eleven pixel props.
const assert = require('node:assert');
const path = require('node:path');
const props = require(path.join(__dirname, '../extensions/yana-agent/media/companion-props.js'));

assert.strictEqual(Object.keys(props.SPRITES).length, 11, 'eleven props');
assert.strictEqual(props.DAY.length, 5);
assert.strictEqual(props.NIGHT.length, 6);
assert.deepStrictEqual([...props.DAY, ...props.NIGHT].sort(), Object.keys(props.SPRITES).sort(), 'every prop belongs to day or night');
for (const [name, sprite] of Object.entries(props.SPRITES)) {
	assert.strictEqual(sprite.rows.length, 7, `${name}: 7 rows`);
	for (const row of sprite.rows) {
		assert.strictEqual(row.length, 7, `${name}: rows are 7 wide`);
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
assert.strictEqual(props.pick(false, 99).length, 5, 'never more than the set holds');
assert.deepStrictEqual(props.pick(true, 0), []);
console.log('companion-props: PASS');

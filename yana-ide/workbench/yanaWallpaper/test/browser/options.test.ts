/*---------------------------------------------------------------------------------------------
 *  Yana Studio. MIT License.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { areaVeils, FRAME_RATES, nextWallpaper, readChoice, readNumber, WALLPAPER_NUMBERS, wallpaperFilter } from '../../browser/options.js';

suite('Yana wallpaper options', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('numbers are clamped and fall back', () => {
		const { speed } = WALLPAPER_NUMBERS;
		assert.deepStrictEqual([undefined, '2', NaN, Infinity, -1, 99, 2].map(value => readNumber(value, speed)), [1, 1, 1, 1, 0.25, 3, 2]);
	});

	test('choices outside the list fall back', () => {
		assert.deepStrictEqual([60, 61, '60', undefined].map(value => readChoice(value, FRAME_RATES, 30)), [60, 30, 30, 30]);
	});

	test('the filter is empty at the defaults', () => {
		assert.strictEqual(wallpaperFilter(100, 100, 0), '');
		assert.strictEqual(wallpaperFilter(80, 0, 4), 'brightness(80%) saturate(0%) blur(4px)');
	});

	test('area veils keep only known areas and clamp them', () => {
		assert.deepStrictEqual(areaVeils({ editor: 0, terminal: 200, sideBar: 'x', other: 5 }), { editor: 100, terminal: 20 });
		assert.deepStrictEqual([null, 'x', undefined].map(areaVeils), [{}, {}, {}]);
	});

	test('next wallpaper wraps around', () => {
		assert.deepStrictEqual(['a', 'b', 'zzz'].map(id => nextWallpaper(['a', 'b'], id)), ['b', 'a', 'a']);
		assert.strictEqual(nextWallpaper([], 'a'), undefined);
	});
});

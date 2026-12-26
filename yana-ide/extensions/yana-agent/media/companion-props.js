// SPDX-License-Identifier: GPL-3.0-only
// Fourteen small pixel props that sit beside the Yana rabbit: seven for day (light themes), seven for night (dark themes).
// Drawn for Yana on 2026-12-06 as 7x7 grids; no art taken from any other project. The DOM is built with createElementNS, never innerHTML.
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.YanaProps = factory();
}(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	// Each sprite: 7 rows of 7 characters; '.' is empty, other letters are looked up in `colors`.
	const SPRITES = {
		sun: { colors: { y: '#ffd54a', o: '#ffb300' }, rows: ['...y...', '.y.y.y.', '..yyy..', 'yyyoyyy', '..yyy..', '.y.y.y.', '...y...'] },
		cloud: { colors: { w: '#e8f1ff', b: '#bcd3f2' }, rows: ['.......', '..www..', '.wwwww.', 'wwwwwww', 'bbbbbbb', '.......', '.......'] },
		flower: { colors: { p: '#ff7aa8', y: '#ffd54a', g: '#4caf50' }, rows: ['..ppp..', '.ppypp.', '..ppp..', '...g...', '..gg...', '...g...', '...g...'] },
		kite: { colors: { r: '#ff6b81', d: '#d94560', w: '#ffe3e8', s: '#8a8f98' }, rows: ['.....r.....', '....rwd....', '...rrwdd...', '..rrrwddd..', '.rrrrwdddd.', '..rrrwddd..', '...rrwdd...', '....rwd....', '.....d.....', '....s......', '.....s.....'] },
		balloon: { colors: { r: '#ff5c5c', s: '#8a8f98' }, rows: ['..rrr..', '.rrrrr.', '.rrrrr.', '.rrrrr.', '..rrr..', '...s...', '...s...'] },
		moon: { colors: { m: '#f5f0c8', k: '#d8d29a' }, rows: ['..mmm..', '.mm....', 'mm.....', 'mm.....', 'mm.....', '.mmk...', '..mmm..'] },
		star: { colors: { y: '#ffd84a', w: '#fff6c8' }, rows: ['.....y.....', '.....y.....', '....yyy....', '....ywy....', '..yyyyyyy..', 'yyyywwwyyyy', '..yyyyyyy..', '....ywy....', '....yyy....', '.....y.....', '.....y.....'] },
		lantern: { colors: { r: '#e0523f', y: '#ffd54a', d: '#6b4423' }, rows: ['...d...', '..ddd..', '.rrrrr.', '.ryyyr.', '.ryyyr.', '.rrrrr.', '..ddd..'] },
		candle: { colors: { w: '#f4ecd8', f: '#ffb300', y: '#ffe27a' }, rows: ['...y...', '..fyf..', '...f...', '..www..', '..www..', '..www..', '.wwwww.'] },
		mug: { colors: { w: '#f4ecd8', s: '#cdbfa3', c: '#7b4a2d', h: '#f4ecd8' }, rows: ['...s..s....', '....s..s...', '...s..s....', '.wwwwwwww..', '.wccccccwhh', '.wwwwwwww.h', '.wwwwwwwwhh', '.wwwwwwww..', '..swwwwws..', '...sssss...', '...........'] },
		rocket: { colors: { w: '#f2f5fb', s: '#c3cad8', r: '#e0523f', b: '#4aa3ff', o: '#ffb300', y: '#ffe27a' }, rows: ['.....r.....', '....rrr....', '...wwwws...', '...wwbws...', '...wwbws...', '...wwwws...', '..rwwwwsr..', '.rrwwwwsrr.', '.rr.ooo.rr.', '....ooo....', '.....y.....'] },
		mushroom: { colors: { r: '#e0523f', w: '#ffffff', d: '#b83a2e', s: '#f4ecd8' }, rows: ['...........', '...rrrrr...', '..rrwrrrr..', '.rwrrrrwrr.', 'rrrrrrrrrrr', 'ddddddddddd', '....sss....', '....sss....', '....sss....', '...sssss...', '...........'] },
		tree: { colors: { g: '#4caf50', l: '#7ed957', t: '#8a5a2f' }, rows: ['....ggg....', '...ggggg...', '..gglgggg..', '.ggglggggg.', 'ggggggggggg', '.ggggggggg.', '..ggggggg..', '....ttt....', '....ttt....', '....ttt....', '...ttttt...'] },
		ufo: { colors: { b: '#9ad7ff', s: '#aab4c4', d: '#6b7686', y: '#ffe27a' }, rows: ['....bbb....', '...bbbbb...', '..bbbbbbb..', '.sssssssss.', 'sssyssysyss', '.ddddddddd.', '...y...y...', '..y.....y..', '.y.......y.', '...........', '...........'] }
	};
	// Larger companions, drawn for Yana: they stand where the rabbit stands. The crab is a blocky orange creature with two eye slits, the cat a ginger one with its tail up.
	const CREATURES = {
		crab: {
			colors: { c: '#e17b52', d: '#b85a35', k: '#1c1c1b' },
			rows: ['..cccccccccc..', '..cccccccccc..', '..ckcccccckc..', '..ckcccccckc..', '..cccccccccc..', 'cccccccccccccc', 'cccccccccccccc', '..dddddddddd..', '...c.c..c.c...']
		},
		cat: {
			colors: { o: '#f0a04b', d: '#c97a2b', k: '#1c1c1b', p: '#ff9fb0' },
			rows: ['..oo....oo....', '..oooooooo..o.', '..okooooko..oo', '..oooppooo...o', '..oooooooo..oo', '...oooooooooo.', '...oooooooooo.', '...dddddddddd.', '...o.o...o.o..']
		}
	};
	const DAY = ['sun', 'cloud', 'flower', 'kite', 'balloon', 'tree', 'mushroom'];
	const NIGHT = ['moon', 'star', 'lantern', 'candle', 'mug', 'rocket', 'ufo'];
	const SIZE = 7;

	/** Picks `count` different props for the day or the night set; `random` is injectable for tests. */
	function pick(isDark, count = 3, random = Math.random) {
		const pool = (isDark ? NIGHT : DAY).slice();
		const chosen = [];
		while (chosen.length < count && pool.length) chosen.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
		return chosen;
	}

	/** The pixels of one sprite as { x, y, color } cells (what an SVG draws). */
	function cells(name) {
		const sprite = SPRITES[name] || CREATURES[name];
		if (!sprite) return [];
		const found = [];
		sprite.rows.forEach((row, y) => [...row].forEach((letter, x) => { if (letter !== '.') found.push({ x, y, color: sprite.colors[letter] }); }));
		return found;
	}

	function svg(name, document) {
		const ns = 'http://www.w3.org/2000/svg';
		const node = document.createElementNS(ns, 'svg');
		const rows = (SPRITES[name] || CREATURES[name] || { rows: [] }).rows;
		node.setAttribute('viewBox', `0 0 ${rows[0]?.length || SIZE} ${rows.length || SIZE}`);
		node.setAttribute('shape-rendering', 'crispEdges');
		node.setAttribute('aria-hidden', 'true');
		for (const cell of cells(name)) {
			const rect = document.createElementNS(ns, 'rect');
			rect.setAttribute('x', String(cell.x));
			rect.setAttribute('y', String(cell.y));
			rect.setAttribute('width', '1');
			rect.setAttribute('height', '1');
			rect.setAttribute('fill', cell.color);
			node.append(rect);
		}
		return node;
	}

	return { SPRITES, CREATURES, DAY, NIGHT, SIZE, pick, cells, svg };
}));

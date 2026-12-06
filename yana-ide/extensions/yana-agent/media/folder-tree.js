// SPDX-License-Identifier: GPL-3.0-only
// Project partitions: a folder name like "Work / Clients / Acme" is a path of up to three levels.
// One module for both sides: the extension normalises names with it, the History screen builds its tree with it.
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.YanaFolders = factory();
}(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const MAX_LEVELS = 3;
	const MAX_SEGMENT = 24;
	const SEPARATOR = ' / ';
	const MAX_NAME = MAX_LEVELS * MAX_SEGMENT + (MAX_LEVELS - 1) * SEPARATOR.length;

	/** "  Work/ Clients //Acme/Extra " -> "Work / Clients / Acme" (empty segments dropped, levels and lengths capped). */
	function normalize(name) {
		const segments = String(name ?? '').split('/').map(part => part.replace(/\s+/g, ' ').trim().slice(0, MAX_SEGMENT).trim()).filter(Boolean);
		return segments.slice(0, MAX_LEVELS).join(SEPARATOR);
	}

	/**
	 * Items with a `folder` become a tree: [{ name, path, depth, items, children, count }] sorted A to Z at every level.
	 * `count` covers the whole branch. Items without a folder are not part of the tree.
	 */
	function buildTree(items) {
		const roots = [];
		const find = (list, name, path, depth) => {
			let node = list.find(entry => entry.name === name);
			if (!node) {
				node = { name, path, depth, items: [], children: [], count: 0 };
				list.push(node);
			}
			return node;
		};
		for (const item of items) {
			const folder = normalize(item.folder);
			if (!folder) continue;
			let list = roots;
			let node;
			folder.split(SEPARATOR).forEach((name, depth) => {
				node = find(list, name, folder.split(SEPARATOR).slice(0, depth + 1).join(SEPARATOR), depth);
				node.count += 1;
				list = node.children;
			});
			node.items.push(item);
		}
		const sort = list => { list.sort((a, b) => a.name.localeCompare(b.name)); list.forEach(node => sort(node.children)); };
		sort(roots);
		return roots;
	}

	return { MAX_LEVELS, MAX_SEGMENT, MAX_NAME, SEPARATOR, normalize, buildTree };
}));

// SPDX-License-Identifier: GPL-3.0-only
// The model picker as a grid of tiles grouped by family, with a search box. Written for Yana on 2026-12-06 after the
// "periodic table" picker of Obsidian Prism (https://github.com/RMvdesi/obsidian-prism); that one maps Antigravity's own
// model names, so no code or data was taken. DOM built with textContent only.
(function () {
	'use strict';

	const SHORT_LIMIT = 22;

	// "claude-opus-5-5" -> family "claude-opus", rest "5-5". Ids without a dash form their own family.
	function split(id) {
		const parts = String(id).split(/[-:/]/);
		const at = parts.findIndex((part, index) => index > 0 && /^\d/.test(part));
		const cut = at > 0 ? at : Math.min(parts.length, 2);
		return { family: parts.slice(0, cut).join('-') || id, rest: parts.slice(cut).join(' ') || id };
	}

	// "claude-opus" + "5 5" -> "Opus 5.5"; "gpt" + "5 mini" -> "Gpt 5 mini". Long tails are shortened.
	function label(family, rest) {
		const version = rest.replace(/(\d) (\d)(?!\d)/g, '$1.$2');
		const last = family.split('-').pop();
		const text = (/^[\d. ]*$/.test(version) ? last.charAt(0).toUpperCase() + last.slice(1) + ' ' : '') + version;
		return text.length > SHORT_LIMIT ? text.slice(0, SHORT_LIMIT - 1) + '…' : text;
	}

	function groups(models, details) {
		const byId = new Map((details || []).map(item => [item.id, item]));
		const map = new Map();
		for (const id of models) {
			const { family, rest } = split(id);
			const detail = byId.get(id) || {};
			if (!map.has(family)) map.set(family, []);
			map.get(family).push({ id, name: label(family, rest), context: detail.context || '', tags: detail.tags || [] });
		}
		return [...map].map(([family, items]) => ({ family, items }));
	}

	function create({ el, button, onPick }) {
		function render({ models, details, current }) {
			const root = el('div', 'model-grid');
			const search = el('input', 'model-grid-search');
			search.type = 'search';
			search.placeholder = 'Search models';
			search.setAttribute('aria-label', 'Search models');
			const body = el('div', 'model-grid-body');

			function draw() {
				const wanted = search.value.trim().toLowerCase();
				body.replaceChildren();
				for (const { family, items } of groups(models, details)) {
					const shown = items.filter(item => !wanted || (family + ' ' + item.id + ' ' + item.tags.join(' ')).toLowerCase().includes(wanted));
					if (!shown.length) continue;
					const section = el('div', 'model-grid-family');
					section.append(el('div', 'model-grid-label', family));
					const tiles = el('div', 'model-grid-tiles');
					for (const item of shown) {
						const tile = button('model-tile' + (item.id === current ? ' current' : ''), '', () => onPick(item.id), item.id);
						tile.dataset.model = item.id;
						tile.setAttribute('aria-pressed', String(item.id === current));
						tile.append(el('span', 'model-tile-name', item.name), item.context ? el('span', 'model-tile-context', item.context) : document.createComment(''));
						tiles.append(tile);
					}
					section.append(tiles);
					body.append(section);
				}
				if (!body.childElementCount) body.append(el('div', 'model-grid-none', 'No model matches. Use "Change provider or enter a model" below.'));
			}

			search.addEventListener('input', draw);
			draw();
			root.append(search, body);
			return { root, focus: () => search.focus() };
		}
		return { render };
	}

	window.YanaModelGrid = { create, split, groups };
}());

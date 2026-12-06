// SPDX-License-Identifier: GPL-3.0-only
// The animated background behind the Welcome and Onboarding pages: a fixed layer that survives their re-renders.
(function () {
	'use strict';
	// Cards, panels and tiles of any page rise in one after another when they are drawn: a new tab, a new screen.
	const RISERS = '.card, .option-card, .action-card, .highlight-item, .toc, .btn-card, .panel, .tile';
	const MAX_STAGGER = 8;
	let risersWatched = false;
	function watchRisers() {
		if (risersWatched) return;
		risersWatched = true;
		new MutationObserver(records => {
			const fresh = new Map(); // parent -> number of risers already placed in it during this batch
			for (const record of records) {
				for (const node of record.addedNodes) {
					if (node.nodeType !== Node.ELEMENT_NODE) continue;
					const found = node.matches(RISERS) ? [node] : [...node.querySelectorAll(RISERS)];
					for (const card of found) {
						if (card.classList.contains('fx-in')) continue;
						const order = fresh.get(card.parentNode) || 0;
						fresh.set(card.parentNode, order + 1);
						card.style.setProperty('--fx-i', String(Math.min(order, MAX_STAGGER)));
						card.classList.add('fx-in');
						card.addEventListener('animationend', () => card.classList.remove('fx-in'), { once: true });
					}
				}
			}
		}).observe(document.body, { childList: true, subtree: true });
	}

	function start({ quiet = false } = {}) {
		watchRisers();
		const layer = document.createElement('div');
		layer.className = quiet ? 'fx-backdrop fx-quiet' : 'fx-backdrop';
		document.body.prepend(layer);
		let fx = {};
		const horizon = window.YanaHorizon?.create({ host: layer, listen: window, isEmpty: () => true, options: () => fx });
		return {
			update(next) {
				fx = next || {};
				document.body.classList.toggle('fx-no-flow', fx.wordmark === false);
				document.body.classList.toggle('fx-saver', fx.saver === true);
				horizon?.sync();
			}
		};
	}
	window.YanaBackdrop = { start };

	// Pages dressed by features/effects.js carry their switches on <body data-fx>; start without any page code.
	if (document.body?.dataset.fx && !window.YanaBackdropPage) {
		try {
			window.YanaBackdropPage = start({ quiet: true });
			window.YanaBackdropPage.update(JSON.parse(document.body.dataset.fx));
		} catch (error) {
			console.warn('page effects unavailable:', error.message);
		}
	}
}());

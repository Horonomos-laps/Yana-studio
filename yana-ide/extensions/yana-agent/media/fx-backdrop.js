// SPDX-License-Identifier: GPL-3.0-only
// The animated background behind the Welcome and Onboarding pages: a fixed layer that survives their re-renders.
(function () {
	'use strict';
	function start({ quiet = false } = {}) {
		const layer = document.createElement('div');
		layer.className = quiet ? 'fx-backdrop fx-quiet' : 'fx-backdrop';
		document.body.prepend(layer);
		let fx = {};
		const horizon = window.YanaHorizon?.create({ host: layer, listen: window, isEmpty: () => true, options: () => fx });
		return {
			update(next) {
				fx = next || {};
				document.body.classList.toggle('fx-no-flow', fx.wordmark === false);
				horizon?.sync();
			}
		};
	}
	window.YanaBackdrop = { start };
}());

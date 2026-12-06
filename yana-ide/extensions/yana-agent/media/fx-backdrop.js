// SPDX-License-Identifier: GPL-3.0-only
// The animated background behind the Welcome and Onboarding pages: a fixed layer that survives their re-renders.
(function () {
	'use strict';
	function start() {
		const layer = document.createElement('div');
		layer.className = 'fx-backdrop';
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

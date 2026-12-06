// SPDX-License-Identifier: GPL-3.0-only
// The Yana rabbit that sits on the top edge of the composer. It reacts to the chat: it bounces while Yana works,
// hops when a reply is done, dozes after a quiet while and wakes when you come back. Written for Yana on 2026-12-06
// after the "pixel companions" idea of Obsidian Prism (https://github.com/RMvdesi/obsidian-prism); no code or art taken.
// All motion is CSS, so it costs nothing while it is still. DOM built with textContent only.
(function () {
	'use strict';

	const NAP_MS = 90_000;
	const HOP_MS = 700;

	function create({ host, image, enabled = () => true }) {
		const root = document.createElement('div');
		root.className = 'companion';
		root.setAttribute('role', 'img');
		root.setAttribute('aria-label', 'Yana rabbit');
		const sprite = document.createElement('img');
		sprite.src = image;
		sprite.alt = '';
		sprite.draggable = false;
		const zzz = document.createElement('span');
		zzz.className = 'companion-zzz';
		zzz.textContent = 'z z';
		const props = document.createElement('div');
		props.className = 'companion-props';
		root.append(sprite, zzz, props);

		let busy = false;
		let napTimer, hopTimer;

		const classes = (...names) => names.forEach(name => root.classList.toggle(name, root.dataset.state === name));
		function set(state) {
			root.dataset.state = state;
			classes('idle', 'busy', 'hop', 'asleep');
		}
		function rest() {
			clearTimeout(napTimer);
			set(busy ? 'busy' : 'idle');
			if (!busy) napTimer = setTimeout(() => set('asleep'), NAP_MS);
		}
		function hop() {
			clearTimeout(hopTimer);
			set('hop');
			hopTimer = setTimeout(rest, HOP_MS);
		}

		// Props: three of the day or night set, following the theme. They hop when clicked.
		function dress() {
			const dark = !document.body.classList.contains('vscode-light');
			const names = window.YanaProps?.pick(dark) || [];
			props.replaceChildren(...names.map(name => {
				const prop = document.createElement('span');
				prop.className = 'companion-prop';
				prop.title = name;
				prop.append(window.YanaProps.svg(name, document));
				prop.addEventListener('click', event => {
					event.stopPropagation();
					prop.classList.remove('wiggle');
					void prop.offsetWidth;
					prop.classList.add('wiggle');
				});
				return prop;
			}));
		}
		new MutationObserver(dress).observe(document.body, { attributes: true, attributeFilter: ['class'] });

		// Easter egg: five quick clicks on the rabbit and it wears a rainbow cape for a while.
		const CAPE_CLICKS = 5;
		const CAPE_WINDOW_MS = 3000;
		const CAPE_MS = 8000;
		let clicks = [];
		let capeTimer;
		function maybeCape() {
			const now = Date.now();
			clicks = clicks.filter(at => now - at < CAPE_WINDOW_MS).concat(now);
			if (clicks.length < CAPE_CLICKS) return;
			clicks = [];
			root.classList.add('cape');
			clearTimeout(capeTimer);
			capeTimer = setTimeout(() => root.classList.remove('cape'), CAPE_MS);
		}
		root.addEventListener('click', maybeCape);
		root.addEventListener('click', hop);
		for (const type of ['pointermove', 'keydown']) {
			window.addEventListener(type, () => { if (root.dataset.state === 'asleep') rest(); }, { passive: true });
		}

		function mount() {
			if (!enabled()) return root.remove();
			if (!root.isConnected) { host.before(root); dress(); }
			rest();
		}

		return {
			mount,
			busy(on) {
				if (busy === on) return;
				busy = on;
				if (!on && root.isConnected) hop(); // finished: celebrate once
				else rest();
			},
			poke() { if (root.isConnected && root.dataset.state === 'asleep') rest(); }
		};
	}

	window.YanaCompanion = { create };
}());

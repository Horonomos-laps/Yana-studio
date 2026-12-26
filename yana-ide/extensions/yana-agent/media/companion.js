// SPDX-License-Identifier: GPL-3.0-only
// The Yana rabbit that sits on the top edge of the composer. It reacts to the chat: it bounces while Yana works,
// hops when a reply is done, dozes after a quiet while and wakes when you come back. Written for Yana on 2026-12-06
// after the "pixel companions" idea of Obsidian Prism (https://github.com/RMvdesi/obsidian-prism); no code or art taken.
// All motion is CSS, so it costs nothing while it is still. DOM built with textContent only.
(function () {
	'use strict';

	const NAP_MS = 90_000;
	const HOP_MS = 700;
	const MAX_LEAN_DEG = 7; // how far it leans towards the pointer
	const WANDER_MIN_MS = 25_000; // a side step every so often while it is idle
	const WANDER_SPAN_MS = 20_000;
	const STEP_MS = 1300;
	// How soon it naps and how often it moves, against the normal pace. Quiet: no side steps and no leaning.
	const ENERGY = { quiet: { nap: 0.5, wander: 0 }, normal: { nap: 1, wander: 1 }, lively: { nap: 3, wander: 0.35 } };
	const LIVELY_HOP_CHANCE = 0.4;
	const CREATURE_NAMES = { crab: 'Yana crab', cat: 'Yana cat' }; // anything else is the rabbit

	/** Lean angle in degrees for a pointer at `pointerX`, from a companion centred on `centerX`: -MAX..MAX. */
	function leanFor(pointerX, centerX, reach = 360) {
		if (!Number.isFinite(pointerX) || !Number.isFinite(centerX)) return 0;
		const share = Math.max(-1, Math.min(1, (pointerX - centerX) / reach));
		return Math.round(share * MAX_LEAN_DEG * 10) / 10;
	}

	const energy = () => ENERGY[document.documentElement.dataset.petEnergy] || ENERGY.normal;
	const motionAllowed = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && !['off', 'calm'].includes(document.documentElement.dataset.motion);

	function create({ host, image, enabled = () => true, species = () => 'rabbit' }) {
		const root = document.createElement('div');
		root.className = 'companion';
		root.setAttribute('role', 'img');
		root.setAttribute('aria-label', 'Yana rabbit');
		const rabbitImage = () => {
			const node = document.createElement('img');
			node.src = image;
			node.alt = '';
			node.draggable = false;
			return node;
		};
		let sprite = rabbitImage();
		let current = 'rabbit';
		// Swap the drawing when the setting changes; the states and animations stay the same.
		function skin() {
			const wanted = Object.hasOwn(CREATURE_NAMES, species()) && window.YanaProps ? species() : 'rabbit';
			if (wanted === current) return;
			const next = wanted === 'rabbit' ? rabbitImage() : window.YanaProps.svg(wanted, document);
			if (wanted !== 'rabbit') next.classList.add('crab'); // the styles of every drawn creature
			sprite.replaceWith(next);
			sprite = next;
			current = wanted;
			root.setAttribute('aria-label', CREATURE_NAMES[wanted] || 'Yana rabbit');
		}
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
			if (!busy) napTimer = setTimeout(() => set('asleep'), NAP_MS * energy().nap);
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
				prop.dataset.name = name;
				prop.style.setProperty('--prop-delay', `${-Math.round(Math.random() * 40) / 10}s`);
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
		// Leaning towards the pointer: one frame at most, nothing while the motion preset is calm or off.
		let leanFrame = 0;
		window.addEventListener('pointermove', event => {
			if (leanFrame || !root.isConnected) return;
			const x = event.clientX;
			leanFrame = requestAnimationFrame(() => {
				leanFrame = 0;
				const box = root.getBoundingClientRect();
				root.style.setProperty('--lean', `${motionAllowed() && energy().wander ? leanFor(x, box.left + box.width / 2) : 0}deg`);
			});
		}, { passive: true });

		// Every 25 to 45 seconds of being idle it takes a small step to one side and back.
		let wanderTimer;
		let stepTimer;
		function wander() {
			clearTimeout(wanderTimer);
			const { wander: pace } = energy();
			wanderTimer = setTimeout(() => {
				const free = root.dataset.state === 'idle' && root.isConnected && motionAllowed() && pace > 0;
				if (free && pace < 1 && Math.random() < LIVELY_HOP_CHANCE) hop();
				else if (free) {
					root.dataset.dir = Math.random() < 0.5 ? 'l' : 'r';
					root.classList.add('step');
					clearTimeout(stepTimer);
					stepTimer = setTimeout(() => root.classList.remove('step'), STEP_MS);
				}
				wander();
			}, (WANDER_MIN_MS + Math.random() * WANDER_SPAN_MS) * (pace || 1));
		}

		root.addEventListener('click', maybeCape);
		root.addEventListener('click', hop);
		for (const type of ['pointermove', 'keydown']) {
			window.addEventListener(type, () => { if (root.dataset.state === 'asleep') rest(); }, { passive: true });
		}

		function mount() {
			if (!enabled()) { clearTimeout(wanderTimer); return root.remove(); }
			skin();
			if (!root.isConnected) { host.before(root); dress(); wander(); }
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

	window.YanaCompanion = { create, leanFor };
}());

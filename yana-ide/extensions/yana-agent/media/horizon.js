// SPDX-License-Identifier: GPL-3.0-only
// The character field with ripples, and the blue horizon glow, behind an empty chat. Both renderers are Obsidian Prism's (c) 2026 RMvdesi, GPL-3.0, unmodified
// (vendor/obsidian-prism/ripple-core.js). This file only decides when it runs, to keep the machine cool:
// empty chat only, 30 frames a second, stopped when hidden, a single still frame when motion is reduced.
(function () {
	'use strict';

	const FRAME_MS = 1000 / 24;
	const CALM_FRAME_MS = 1000 / 12; // the 'calm' preset: half the frame rate
	const GLOW_STRENGTH = { low: 0.5, normal: 1, high: 1.4 };
	const RADIUS_SCALE = { sharp: 0.4, default: 1, round: 1.7 };
	const CODE_FONTS = {
		system: 'ui-monospace, Menlo, Consolas, monospace',
		'sf-mono': '"SF Mono", SFMono-Regular, ui-monospace, Menlo, monospace',
		jetbrains: '"JetBrains Mono", ui-monospace, Menlo, monospace',
		fira: '"Fira Code", ui-monospace, Menlo, monospace'
	};

	// Corner radius, code font, ligatures and the motion preset reach every Yana page through the same options.
	function applyLook(fx) {
		const root = document.documentElement;
		root.style.setProperty('--y-rs', String(RADIUS_SCALE[fx.radius] ?? 1));
		if (CODE_FONTS[fx.codeFont]) root.style.setProperty('--y-mono', CODE_FONTS[fx.codeFont]);
		else root.style.removeProperty('--y-mono');
		root.style.setProperty('--y-liga', fx.ligatures ? 'normal' : 'none');
		root.dataset.motion = fx.motion || 'full';
		root.dataset.rim = fx.rim === false ? 'off' : 'on';
		root.dataset.rimAlways = fx.rimAlways ? 'on' : 'off';
		root.dataset.rimPalette = fx.rimPalette || 'rainbow';
		root.dataset.wordPalette = fx.wordmarkPalette || 'rainbow';
		root.dataset.petSide = fx.companionSide || 'right';
		root.dataset.petEnergy = fx.companionEnergy || 'normal';
		root.style.setProperty('--fx-color', fx.color || '#5b8cff');
		root.style.setProperty('--fx-word-speed', String(fx.wordmarkSpeed ?? 1));
		root.style.setProperty('--fx-rim-speed', String(fx.rimSpeed ?? 1));
		root.style.setProperty('--fx-rim-width', `${fx.rimWidth ?? 1.5}px`);
		root.style.setProperty('--fx-pet-size', String((fx.companionSize ?? 100) / 100));
	}
	const HEIGHT_SHARE = 0.55;
	const MAX_STEP_MS = 100; // after a pause the scene goes on from where it was
	// Automatic saver: drawing that takes over half of the time between frames is halved in rate, twice at most.
	const SLOW_SHARE = 0.5;
	const SLOW_FRAMES = 20;
	const MAX_SLOWDOWN = 4;

	/** Milliseconds between frames: the user's own rate, or the one of the motion preset. */
	function frameInterval(fx) {
		return fx.frameRate ? 1000 / fx.frameRate : fx.motion === 'calm' ? CALM_FRAME_MS : FRAME_MS;
	}

	function create({ host, isEmpty, options = () => ({}), listen = host }) {
		const core = window.__agCsRippleCore;
		if (!core) return { sync() {} };
		const canvas = document.createElement('canvas');
		canvas.className = 'horizon-glow';
		canvas.setAttribute('aria-hidden', 'true');
		let glow, timer;
		const letters = document.createElement('canvas');
		letters.className = 'glyph-field';
		letters.setAttribute('aria-hidden', 'true');
		let field, waves, grid = '', last = 0;
		let scale = 1, letterClock = 0, glowClock = 0, slowdown = 1, slowFrames = 0;

		// Their cell size; the grid is rebuilt only when it changes.
		function drawLetters() {
			const { cellWidth, cellHeight } = core.RIPPLE;
			const fx = options();
			scale = (fx.characterSize ?? 100) / 100;
			const columns = Math.ceil(host.clientWidth / (cellWidth * scale));
			const rows = Math.ceil(host.clientHeight / (cellHeight * scale));
			if (!columns || !rows) return;
			if (grid !== columns + 'x' + rows) {
				grid = columns + 'x' + rows;
				letters.width = columns * cellWidth;
				letters.height = rows * cellHeight;
				waves = core.createWaveField(columns, rows);
				if (field) field.resize(columns, rows, waves, 1);
				else field = core.createGlyphField(letters, columns, rows, waves, { force2D: true });
			}
			letters.style.width = letters.width * scale + 'px';
			letters.style.height = letters.height * scale + 'px';
			letters.style.opacity = String((fx.characterOpacity ?? 100) / 100);
			field.draw(letterClock, dark() ? { dark: true, ink: [146, 148, 156], wave: [214, 218, 228], fontFamily: 'monospace' } : { dark: false, ink: [100, 110, 130], wave: [37, 99, 235], fontFamily: 'monospace' }, still());
		}

		listen.addEventListener('pointermove', event => {
			if (!waves || still() || !letters.isConnected || options().ripples === false || options().motion === 'calm') return;
			const box = letters.getBoundingClientRect();
			const fx = options();
			waves.disturb((event.clientX - box.left) / (core.RIPPLE.cellWidth * scale), (event.clientY - box.top) / (core.RIPPLE.cellHeight * scale), {
				wake: true,
				// The renderer picks these ranges itself; here they are scaled by the user's size and strength.
				radiusScale: (0.78 + Math.random() * 0.92) * (fx.rippleSize ?? 100) / 100,
				amplitudeScale: (0.78 + Math.random() * 0.72) * (fx.rippleStrength ?? 100) / 100,
			});
		}, { passive: true });

		// The background is drawn for dark themes. A Yana wallpaper already paints its own scene (and makes the page
		// transparent), so the two would stack; both cases step aside instead of drawing a solid block.
		const wallpaperOn = () => getComputedStyle(document.documentElement).getPropertyValue('--vscode-yana-wallpaper-body').trim() !== '';
		const suitable = () => !document.body.classList.contains('vscode-light') && !document.body.classList.contains('vscode-high-contrast') && !wallpaperOn();

		const dark = () => !document.body.classList.contains('vscode-light') && !document.body.classList.contains('vscode-high-contrast');
		const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('vscode-reduce-motion') || options().motion === 'off';
		const strength = () => options().glowBrightness != null ? options().glowBrightness / 100 : GLOW_STRENGTH[options().glowStrength] ?? 1;

		function size() {
			const width = host.clientWidth;
			const height = Math.round(host.clientHeight * (options().glowHeight ?? HEIGHT_SHARE * 100) / 100);
			canvas.style.height = height + 'px';
			canvas.style.filter = options().glowHue ? `hue-rotate(${options().glowHue}deg)` : '';
			glow.resize(width, height, 1);
		}

		// Each layer has its own clock, so a speed change never makes it jump.
		function tick(fx) {
			const now = performance.now();
			const step = Math.min(MAX_STEP_MS, now - (last || now));
			last = now;
			letterClock += step * (fx.characterSpeed ?? 1);
			glowClock += step * (fx.glowSpeed ?? 1);
			waves?.advance(step / 1000 * (fx.rippleSpeed ?? 1));
		}

		function slowDown(fx, cost) {
			if (!fx.autoSaver || slowdown >= MAX_SLOWDOWN) return;
			slowFrames = cost > frameInterval(fx) * slowdown * SLOW_SHARE ? slowFrames + 1 : 0;
			if (slowFrames < SLOW_FRAMES) return;
			slowFrames = 0;
			slowdown *= 2;
			run(fx);
		}

		function run(fx) {
			stop();
			timer = setInterval(() => {
				const started = performance.now();
				frame();
				slowDown(options(), performance.now() - started);
			}, frameInterval(fx) * slowdown);
		}

		function frame() {
			const fx = options();
			tick(fx);
			letters.hidden = fx.characters === false;
			canvas.hidden = fx.glow === false;
			if (!letters.hidden) drawLetters();
			if (canvas.hidden) return;
			size();
			if (still()) glow.drawStaticSnapshot(glowClock, { dark: dark(), strength: strength() });
			else glow.draw(glowClock, { dark: dark(), strength: strength() });
		}

		function stop() {
			clearInterval(timer);
			timer = undefined;
		}

		function sync() {
			const fx = options();
			applyLook(fx);
			const show = (fx.glow !== false || fx.characters !== false) && isEmpty() && suitable();
			if (!show) {
				stop();
				glow?.dispose();
				glow = undefined;
				canvas.remove();
				field?.dispose();
				field = waves = undefined;
				grid = '';
				last = 0;
				letters.remove();
				return;
			}
			try {
				if (!glow) {
					host.prepend(letters, canvas);
					glow = core.mountBrandHorizonGlow(canvas, { width: host.clientWidth, height: 1, dpr: 1, force2D: true });
				}
				stop();
				if (document.hidden) return;
				frame();
				if (!fx.autoSaver) slowdown = 1;
				if (!still()) run(fx);
			} catch (error) {
				console.warn('horizon glow unavailable:', error.message);
				stop();
				canvas.remove();
				letters.remove();
			}
		}

		document.addEventListener('visibilitychange', sync);
		// Theme and wallpaper changes arrive as a class or style change on the page.
		const themeWatch = new MutationObserver(() => sync());
		themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
		themeWatch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		new ResizeObserver(() => { if (glow) frame(); }).observe(host);
		return { sync };
	}

	window.YanaHorizon = { create };
}());

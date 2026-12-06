// SPDX-License-Identifier: GPL-3.0-only
// Usage popover and context guard. The vial itself is Obsidian Prism's (c) 2026 RMvdesi, GPL-3.0, used unmodified
// from vendor/obsidian-prism/ (see the NOTICE there). This file is Yana's wiring, written 2026-12-05.
(function () {
	'use strict';

	const WARN = 0.7;
	const CRITICAL = 0.85;
	const MAX_FRAME_SECONDS = 0.05;

	const short = n => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));
	const empty = () => ({ rate: null, used: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, speed: 0, totalIn: 0, totalOut: 0 });

	function create({ el, button, anchor, fill, text, post }) {
		let data = empty();
		let limit = 0;
		let camp = 'gemini';
		let firstText = 0;
		let popup, vial, frame, last;

		const ratio = () => (limit ? Math.min(1, data.used / limit) : 0);

		const guard = el('div', 'usage-guard');
		guard.hidden = true;
		guard.append(el('span', 'usage-guard-text'), button('usage-guard-new', 'New chat', () => post({ type: 'reset' }), 'Start a new conversation; this one stays in History'));

		function renderMeter() {
			anchor.hidden = !data.used;
			if (anchor.hidden) {
				guard.hidden = true;
				return close();
			}
			const percent = ratio() * 100;
			fill.style.width = limit ? `${Math.max(1, percent)}%` : '0';
			fill.classList.toggle('high', ratio() >= WARN);
			text.textContent = limit ? `${short(data.used)} / ${short(limit)}` : `${short(data.used)} tokens`;
			guard.hidden = ratio() < CRITICAL;
			guard.firstChild.textContent = `Context is ${Math.round(percent)}% full. Replies may lose earlier details.`;
			if (popup) renderRows();
		}

		function rows() {
			const prompt = data.input + data.cacheRead + data.cacheWrite;
			return [
				['Context', limit ? `${short(data.used)} of ${short(limit)} (${Math.round(ratio() * 100)}%)` : `${short(data.used)}, window unknown`],
				['Input', short(data.input)],
				['Output', short(data.output)],
				['Cache read', short(data.cacheRead)],
				['Cache write', short(data.cacheWrite)],
				['Cache hit', data.cacheRead && prompt ? `${Math.round((data.cacheRead / prompt) * 100)}%` : 'none reported'],
				['Output speed', data.speed ? `${data.speed} tokens/s` : 'unknown'],
				...(data.rate ? [['Rate limit left', `${short(data.rate.requests_remaining)}/${short(data.rate.requests_limit)} requests · ${short(data.rate.tokens_remaining)}/${short(data.rate.tokens_limit)} tokens`]] : []),
				['This chat', `${short(data.totalIn)} in, ${short(data.totalOut)} out`]
			];
		}

		function renderRows() {
			popup.querySelector('.usage-rows').replaceChildren(...rows().map(([name, value]) => {
				const row = el('div', 'usage-row');
				row.append(el('span', 'usage-name', name), el('span', 'usage-value', value));
				return row;
			}));
			vial?.wake();
		}

		function animate(now) {
			const seconds = Math.min(MAX_FRAME_SECONDS, (now - (last || now)) / 1000);
			last = now;
			vial.step(seconds);
			frame = vial.isSettled() ? 0 : requestAnimationFrame(animate);
		}

		function wake() {
			if (!frame && vial) {
				last = 0;
				frame = requestAnimationFrame(animate);
			}
		}

		function mountVial(canvas) {
			const core = window.__agVialCore;
			if (!core) return undefined;
			try {
				return core.mountPhysicalWaterVial(canvas, {
					onWake: wake,
					getState: () => ({ isDark: !document.body.classList.contains('vscode-light'), camp, fill: ratio(), maxTokens: limit || undefined, streaming: false })
				});
			} catch (error) {
				console.warn('usage vial unavailable:', error.message); // the numbers still show
				return undefined;
			}
		}

		function close() {
			if (!popup) return;
			cancelAnimationFrame(frame);
			frame = 0;
			vial?.dispose();
			vial = undefined;
			popup.remove();
			popup = undefined;
		}

		function open() {
			popup = el('div', 'usage-popup');
			const canvas = el('canvas', 'usage-vial');
			popup.append(canvas, el('div', 'usage-rows'), el('div', 'usage-credit', 'Vial from Obsidian Prism by RMvdesi (GPL-3.0)'));
			anchor.parentElement.append(popup);
			vial = mountVial(canvas);
			if (!vial) canvas.remove();
			renderRows();
			wake();
		}

		anchor.tabIndex = 0;
		anchor.setAttribute('role', 'button');
		anchor.title = 'Show usage details';
		const toggle = () => (popup ? close() : open());
		anchor.addEventListener('click', event => { event.stopPropagation(); toggle(); });
		anchor.addEventListener('keydown', event => { if (event.key === 'Enter') toggle(); });
		document.addEventListener('click', event => { if (popup && !popup.contains(event.target)) close(); });
		document.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
		anchor.before(guard);

		return {
			textDelta() { if (!firstText) firstText = performance.now(); },
			metrics(event) {
				const input = event.input_tokens || 0;
				const output = event.output_tokens || 0;
				const cacheRead = event.cache_read_tokens || 0;
				const cacheWrite = event.cache_write_tokens || 0;
				data.totalIn += input;
				data.totalOut += output;
				if (event.rate_limit) data.rate = event.rate_limit;
				const seconds = firstText ? (performance.now() - firstText) / 1000 : 0;
				firstText = 0;
				if (!input && !cacheRead) return renderMeter();
				// Cached tokens still occupy the window, so they count towards it.
				Object.assign(data, { input, output, cacheRead, cacheWrite, used: input + cacheRead + cacheWrite + output, speed: seconds > 0.2 ? Math.round(output / seconds) : 0 });
				renderMeter();
			},
			configure(contextLimit, provider) {
				limit = contextLimit || 0;
				camp = provider === 'anthropic' ? 'claude' : 'gemini';
				renderMeter();
			},
			reset() {
				data = empty();
				firstText = 0;
				renderMeter();
			}
		};
	}

	window.YanaUsage = { create };
}());

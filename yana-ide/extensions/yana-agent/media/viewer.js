// SPDX-License-Identifier: GPL-3.0-only
// The file viewer tab. DOM is built with textContent only; styles are set through the CSSOM (the page's CSP has no inline styles).
(function () {
	'use strict';

	const vscode = acquireVsCodeApi();
	const body = document.body;
	const kind = body.dataset.kind;
	const source = body.dataset.src;
	const name = body.dataset.name;
	const app = document.getElementById('app');

	function el(tag, className, text) {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	}
	const button = (label, onClick, title) => {
		const node = el('button', 'vbtn', label);
		if (title) node.title = title;
		node.addEventListener('click', onClick);
		return node;
	};
	const bar = (...nodes) => { const row = el('div', 'vbar'); row.append(el('span', 'vname', name), ...nodes); return row; };

	// ----- image: zoom, fit, checkerboard -----
	function image() {
		const ZOOM_STEP = 1.25;
		const MIN = 0.05;
		const MAX = 32;
		const stage = el('div', 'stage checker');
		const img = el('img', 'pixels');
		img.src = source;
		img.alt = name;
		img.draggable = false;
		stage.append(img);
		let scale = 1;
		let fit = true;
		const label = el('span', 'vstat', '100%');
		const apply = () => {
			if (fit) {
				img.style.maxWidth = '100%';
				img.style.maxHeight = '100%';
				img.style.width = '';
				img.style.height = '';
			} else {
				img.style.maxWidth = 'none';
				img.style.maxHeight = 'none';
				img.style.width = `${Math.round(img.naturalWidth * scale)}px`;
				img.style.height = `${Math.round(img.naturalHeight * scale)}px`;
			}
			label.textContent = fit ? 'Fit' : `${Math.round(scale * 100)}%`;
		};
		const zoom = factor => { scale = Math.min(MAX, Math.max(MIN, (fit ? 1 : scale) * factor)); fit = false; apply(); };
		img.addEventListener('load', () => { label.textContent = `Fit · ${img.naturalWidth}×${img.naturalHeight}`; });
		stage.addEventListener('wheel', event => { if (!event.ctrlKey && !event.metaKey) return; event.preventDefault(); zoom(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP); }, { passive: false });
		app.append(bar(button('−', () => zoom(1 / ZOOM_STEP), 'Zoom out'), label, button('+', () => zoom(ZOOM_STEP), 'Zoom in'),
			button('100%', () => { scale = 1; fit = false; apply(); }), button('Fit', () => { fit = true; apply(); }),
			button('Checkerboard', () => stage.classList.toggle('checker'), 'Show or hide the transparency checkerboard')), stage);
	}

	// ----- video and audio -----
	function media() {
		const FRAME = 1 / 30; // one frame at 30 fps
		const player = el(kind);
		player.src = source;
		player.controls = true;
		player.preload = 'metadata';
		const stage = el('div', 'stage');
		stage.append(player);
		const extras = [];
		if (kind === 'video') {
			const step = delta => { player.pause(); player.currentTime = Math.max(0, Math.min(player.duration || 0, player.currentTime + delta)); };
			extras.push(button('◂ frame', () => step(-FRAME), 'Back one frame (,)'), button('frame ▸', () => step(FRAME), 'Forward one frame (.)'));
			window.addEventListener('keydown', event => { if (event.key === ',') step(-FRAME); else if (event.key === '.') step(FRAME); });
		}
		app.append(bar(...extras), stage);
	}

	// ----- table: search, sort, sticky header -----
	function table() {
		const SHOW = 2000;
		const state = { query: '', column: -1, descending: false };
		let data = { columns: [], rows: [] };
		const search = el('input', 'vsearch');
		search.type = 'search';
		search.placeholder = 'Search rows';
		const count = el('span', 'vstat', 'Loading…');
		const head = el('thead');
		const rowsBody = el('tbody');
		const grid = el('table', 'vtable');
		grid.append(head, rowsBody);
		const stage = el('div', 'stage scroll');
		stage.append(grid);

		function draw() {
			const indexes = window.YanaTable.view(data.rows, state);
			rowsBody.replaceChildren(...indexes.slice(0, SHOW).map(index => {
				const tr = el('tr');
				tr.append(...data.columns.map((_, column) => el('td', '', data.rows[index][column] ?? '')));
				return tr;
			}));
			count.textContent = `${indexes.length.toLocaleString()} of ${data.rows.length.toLocaleString()} rows${indexes.length > SHOW ? ` · first ${SHOW.toLocaleString()} shown` : ''}${data.skipped ? ` · ${data.skipped} bad lines skipped` : ''}`;
			head.replaceChildren(...[(() => {
				const tr = el('tr');
				tr.append(...data.columns.map((column, index) => {
					const th = el('th', '', column + (state.column === index ? (state.descending ? ' ▾' : ' ▴') : ''));
					th.tabIndex = 0;
					const sort = () => { state.descending = state.column === index && !state.descending; state.column = index; draw(); };
					th.addEventListener('click', sort);
					th.addEventListener('keydown', event => { if (event.key === 'Enter') sort(); });
					return th;
				}));
				return tr;
			})()]);
		}
		search.addEventListener('input', () => { state.query = search.value; draw(); });
		window.addEventListener('message', event => {
			const message = event.data;
			if (message?.type === 'table') { data = window.YanaTable.parse(message.text, message.extension); draw(); }
			else if (message?.type === 'error') count.textContent = `Could not read the file: ${message.message}`;
		});
		app.append(bar(search, count), stage);
	}

	// ----- font specimen -----
	function font() {
		const FAMILY = 'YanaViewerFont';
		const sheet = new CSSStyleSheet();
		sheet.insertRule(`@font-face { font-family: "${FAMILY}"; src: url("${source.replace(/"/g, '%22')}"); }`);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		const SAMPLE = 'The quick brown fox jumps over the lazy dog 0123456789';
		const text = el('input', 'vsearch');
		text.value = SAMPLE;
		const stage = el('div', 'stage scroll');
		const lines = [12, 16, 24, 36, 48, 72].map(size => {
			const line = el('div', 'specimen', SAMPLE);
			line.style.fontFamily = `"${FAMILY}", sans-serif`;
			line.style.fontSize = `${size}px`;
			return line;
		});
		stage.append(...lines, el('div', 'specimen glyphs', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 !?@#%&*()[]{}<>=+-/'));
		stage.lastChild.style.fontFamily = `"${FAMILY}", sans-serif`;
		stage.lastChild.style.fontSize = '28px';
		text.addEventListener('input', () => lines.forEach(line => { line.textContent = text.value || SAMPLE; }));
		app.append(bar(text), stage);
	}

	({ image, video: media, audio: media, table, font }[kind] || (() => app.append(el('div', 'vstat', 'Unsupported file.'))))();
	vscode.postMessage({ type: 'ready' });
}());

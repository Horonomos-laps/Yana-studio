// SPDX-License-Identifier: GPL-3.0-only
// Translates the chat panel after it is drawn, from one dictionary per language (window.YanaStrings.<code>), so the
// panel code stays plain English and a new language is only a new data file. Text the person or the model wrote
// (messages, titles, diffs, file names) is never touched. Unknown text stays English.
// A dictionary is { exact: { 'English': 'Translation' }, patterns: [[ '^regex with (groups)$', 'text with $1' ]] }.
(function () {
	'use strict';

	const SKIP = [
		'.reply', '.intent', '.markdown', '.side-answer', '.side-quote', '.checkpoint-patch', '.suggest-chip', '.mono-user',
		'.recent-title', '.hv-title', '.hv-preview', '.conversation-title', '.checkpoint-path', '.diff-file', '.diff-body',
		'.attachment-file-name', '.model-tile', '.model-grid-label', '.slash-name', '.slash-about', '.mentions-item', '.assistant-card-name',
		'[translate="no"]', 'textarea', 'code', 'pre', 'script', 'style'
	].join(',');
	const ATTRS = ['placeholder', 'title', 'aria-label'];
	const BATCH_MS = 30; // gather the changes of one redraw and translate them together

	let code = 'en';
	let dict = null;
	let patterns = [];
	const shownText = new WeakMap(); // text node -> { source, shown }
	const shownAttr = new WeakMap(); // element -> { name: { source, shown } }
	let pending = new Set();
	let queued = false;
	let observer;

	function lookup(source) {
		if (!dict) return null;
		const lead = /^\s*/.exec(source)[0];
		const trail = /\s*$/.exec(source)[0];
		const core = source.trim();
		if (!core) return null;
		const found = translate(core);
		return found === null ? null : lead + found + trail;
	}

	function translate(core) {
		if (Object.hasOwn(dict.exact, core)) return dict.exact[core];
		for (const [regex, template] of patterns) {
			const match = regex.exec(core);
			if (match) return template.replace(/\$(\d)/g, (_, n) => lookup(match[n] ?? '') ?? match[n] ?? '');
		}
		return null;
	}

	function textNode(node) {
		if (node.parentElement?.closest(SKIP)) return;
		const known = shownText.get(node);
		const source = known && node.data === known.shown ? known.source : node.data;
		const result = lookup(source);
		const shown = result ?? source;
		if (node.data !== shown) node.data = shown;
		shownText.set(node, { source, shown });
	}

	function attrs(element) {
		if (element.closest(SKIP) && !element.matches('textarea, input')) return;
		const memory = shownAttr.get(element) || {};
		for (const name of ATTRS) {
			const value = element.getAttribute(name);
			if (value === null) continue;
			const known = memory[name];
			const source = known && value === known.shown ? known.source : value;
			const shown = lookup(source) ?? source;
			if (value !== shown) element.setAttribute(name, shown);
			memory[name] = { source, shown };
		}
		shownAttr.set(element, memory);
	}

	function walk(root) {
		if (root.nodeType === Node.TEXT_NODE) return textNode(root);
		if (root.nodeType !== Node.ELEMENT_NODE) return;
		if (root.matches('script, style')) return;
		const tree = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
		let node = root;
		do {
			if (node.nodeType === Node.TEXT_NODE) textNode(node);
			else if (node.matches?.('[placeholder],[title],[aria-label]')) attrs(node);
		} while ((node = tree.nextNode()));
	}

	function flush() {
		queued = false;
		const batch = pending;
		pending = new Set();
		for (const node of batch) if (node.isConnected) walk(node);
		observer?.takeRecords();
	}

	function schedule(node) {
		pending.add(node);
		if (!queued) {
			queued = true;
			setTimeout(flush, BATCH_MS); // not requestAnimationFrame: it does not run while the page is hidden
		}
	}

	function watch() {
		if (observer) return;
		observer = new MutationObserver(records => {
			for (const record of records) {
				if (record.type === 'childList') record.addedNodes.forEach(schedule);
				else if (record.type === 'characterData') schedule(record.target);
				else if (record.target.nodeType === Node.ELEMENT_NODE) schedule(record.target);
			}
		});
		observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
	}

	function set(next) {
		const wanted = String(next || 'en').toLowerCase().split('-')[0];
		if (wanted === code) return;
		code = wanted;
		const source = window.YanaStrings?.[code];
		dict = source && code !== 'en' ? source : null;
		patterns = dict ? (dict.patterns || []).map(([regex, template]) => [new RegExp(regex), template]) : [];
		watch();
		walk(document.body); // also puts the English back when the language is English or unknown
	}

	window.YanaI18n = { set, current: () => code };
}());

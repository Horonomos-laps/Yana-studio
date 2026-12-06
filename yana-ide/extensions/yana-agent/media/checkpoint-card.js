// SPDX-License-Identifier: GPL-3.0-only
// The card under a reply that lists what the agent changed during the turn, with Review per file and Undo.
// DOM built with textContent only. The extension does the checking, asking and writing.
(function () {
	'use strict';

	const LABEL = { added: 'A', modified: 'M', deleted: 'D' };

	function create({ el, button, append, post }) {
		const cards = new Map(); // checkpoint id → { actions, note }
		const patches = new Map(); // id + path → { body, loaded }

		function counts(file) {
			const box = el('span', 'checkpoint-counts');
			if (file.binary) box.append(el('span', '', 'binary'));
			else box.append(el('span', 'plus', `+${file.added || 0}`), el('span', 'minus', `−${file.removed || 0}`));
			return box;
		}

		// First click loads the diff of that file into the card; later clicks fold it.
		function toggle(id, file, entry) {
			entry.body.hidden = !entry.body.hidden;
			if (entry.body.hidden || entry.loaded) return;
			entry.body.textContent = 'Loading...';
			post({ type: 'checkpoint.patch', id, path: file.path });
		}

		function patched({ id, path, lines, error }) {
			const entry = patches.get(id + '\0' + path);
			if (!entry) return;
			entry.loaded = true;
			entry.body.replaceChildren();
			if (error || !lines?.length) entry.body.append(el('div', 'checkpoint-empty', error || 'No text changes to show (binary or empty file).'));
			for (const line of lines || []) {
				const kind = line.startsWith('+') ? 'diff-line-add' : line.startsWith('-') ? 'diff-line-del' : 'diff-line-ctx';
				entry.body.append(el('div', kind + ' checkpoint-line', line));
			}
			const open = button('checkpoint-open', 'Open side by side', () => post({ type: 'checkpoint.diff', id, path }), 'Compare in the editor');
			entry.body.append(open);
		}

		function render({ id, files }) {
			if (!id || !Array.isArray(files) || files.length === 0) return;
			const card = el('div', 'checkpoint-card');
			const head = el('div', 'checkpoint-head');
			head.append(el('span', 'checkpoint-title', `${files.length} file${files.length === 1 ? '' : 's'} changed in this turn`));
			const actions = el('div', 'checkpoint-actions');
			actions.append(button('checkpoint-undo', 'Undo changes', () => post({ type: 'checkpoint.restore', id }), 'Put every file back as it was before this turn'));
			head.append(actions);
			const list = el('div', 'checkpoint-files');
			for (const file of files) {
				const row = button('checkpoint-file mono', '', () => toggle(id, file, entry), 'Show what changed in this file');
				row.append(el('span', `checkpoint-status ${file.status}`, LABEL[file.status] || 'M'), el('span', 'checkpoint-path', file.path), counts(file));
				const body = el('div', 'checkpoint-patch');
				body.hidden = true;
				const entry = { body, loaded: false };
				patches.set(id + '\0' + file.path, entry);
				list.append(row, body);
			}
			const note = el('div', 'checkpoint-note');
			card.append(head, list, note);
			cards.set(id, { actions, note });
			append(card);
		}

		function restored({ id, redo, error }) {
			const card = cards.get(id);
			if (!card) return;
			if (error) {
				card.note.textContent = error;
				return;
			}
			card.note.textContent = 'Files are back as they were before this turn.';
			card.actions.replaceChildren(button('checkpoint-undo', 'Redo', () => post({ type: 'checkpoint.restore', id: redo, redoOf: id }), 'Bring the changes of this turn back'));
		}

		function redone({ redoOf, error }) {
			const card = cards.get(redoOf);
			if (!card) return;
			if (error) {
				card.note.textContent = error;
				return;
			}
			card.note.textContent = 'Changes of this turn are back.';
			card.actions.replaceChildren(button('checkpoint-undo', 'Undo changes', () => post({ type: 'checkpoint.restore', id: redoOf }), 'Put every file back as it was before this turn'));
		}

		return { render, restored, redone, patched };
	}

	window.YanaCheckpoints = { create };
}());

// SPDX-License-Identifier: GPL-3.0-only
// The card under a reply that lists what the agent changed during the turn, with Review per file and Undo.
// DOM built with textContent only. The extension does the checking, asking and writing.
(function () {
	'use strict';

	const LABEL = { added: 'A', modified: 'M', deleted: 'D' };

	function create({ el, button, append, post }) {
		const cards = new Map(); // checkpoint id → { actions, note }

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
				const row = button('checkpoint-file mono', '', () => post({ type: 'checkpoint.diff', id, path: file.path }), 'Compare with the version before this turn');
				row.append(el('span', `checkpoint-status ${file.status}`, LABEL[file.status] || 'M'), el('span', 'checkpoint-path', file.path));
				list.append(row);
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

		return { render, restored, redone };
	}

	window.YanaCheckpoints = { create };
}());

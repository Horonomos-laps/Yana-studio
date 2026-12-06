// SPDX-License-Identifier: GPL-3.0-only
// The "/" skill list above the composer. Arrow keys move, Enter or Tab picks, Escape closes.
(function () {
	'use strict';

	const LIMIT = 60;
	let input, popup, post;
	let skills = [];
	let shown = [];
	let index = 0;

	const query = () => /^\/(\S*)$/.exec(input.value)?.[1];
	const hide = () => { popup.hidden = true; };

	function pick(skill) {
		input.value = '/' + skill.id + ' ';
		hide();
		input.focus();
		input.dispatchEvent(new Event('input'));
	}

	function row(skill, at) {
		const item = document.createElement('div');
		item.className = at === index ? 'slash-item on' : 'slash-item';
		item.setAttribute('role', 'option');
		const name = document.createElement('span');
		name.className = 'slash-name';
		name.textContent = '/' + skill.id;
		const about = document.createElement('span');
		about.className = 'slash-about';
		about.textContent = skill.description;
		item.append(name, about);
		item.addEventListener('mousedown', event => { event.preventDefault(); pick(skill); });
		return item;
	}

	function render() {
		const text = query();
		if (text === undefined) return hide();
		const wanted = text.toLowerCase();
		const starts = skills.filter(s => s.id.toLowerCase().startsWith(wanted));
		const rest = skills.filter(s => !starts.includes(s) && (s.id + ' ' + s.description).toLowerCase().includes(wanted));
		shown = starts.concat(rest).slice(0, LIMIT);
		index = Math.min(index, Math.max(0, shown.length - 1));
		popup.replaceChildren(...shown.map(row));
		if (!shown.length) popup.textContent = skills.length ? 'No matching command' : 'No skills found (core/skills or .claude/skills)';
		popup.hidden = false;
		popup.querySelector('.on')?.scrollIntoView?.({ block: 'nearest' });
	}

	function onKey(event) {
		if (popup.hidden) return;
		if (event.key === 'Escape') return hide();
		if (!shown.length) return;
		const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
		const choose = event.key === 'Enter' || event.key === 'Tab';
		if (!step && !choose) return;
		event.preventDefault();
		event.stopImmediatePropagation(); // Enter must pick, not send
		if (choose) return pick(shown[index]);
		index = (index + step + shown.length) % shown.length;
		render();
	}

	window.YanaSlash = {
		init(inputElement, host, postMessage) {
			input = inputElement;
			post = postMessage;
			skills = (window.YanaCommands?.LIST || []).slice();
			popup = document.createElement('div');
			popup.className = 'slash-popup';
			popup.setAttribute('role', 'listbox');
			popup.hidden = true;
			host.append(popup);
			input.addEventListener('input', () => {
				index = 0;
				if (input.value === '/') post({ type: 'skills.list' }); // read again, skills may have changed
				render();
			});
			input.addEventListener('keydown', onKey);
			input.addEventListener('blur', hide);
		},
		open() {
			input.value = '/';
			input.focus();
			input.dispatchEvent(new Event('input'));
		},
		set(items) {
			const builtins = window.YanaCommands?.LIST || [];
			skills = builtins.concat((Array.isArray(items) ? items : []).filter(item => !builtins.some(command => command.id === item.id)));
			if (!popup.hidden) render();
		}
	};
}());

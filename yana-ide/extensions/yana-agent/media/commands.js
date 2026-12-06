// SPDX-License-Identifier: GPL-3.0-only
// Built-in "/" commands of the chat box: /btw, /compact, /plan, /learn, /grill-me.
// parse() recognises them; they are handled in the panel, never sent to the model as text.
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.YanaCommands = factory();
}(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const LIST = [
		{ id: 'btw', description: 'Ask a side question without adding it to the chat', builtin: true },
		{ id: 'compact', description: 'Summarise this chat, then continue in a fresh one', builtin: true },
		{ id: 'plan', description: 'Switch between Plan (read-only) and Act mode', builtin: true },
		{ id: 'learn', description: 'List what was learned in this chat as notes', builtin: true },
		{ id: 'grill-me', description: 'Have Yana question you about a plan, one question at a time', builtin: true }
	];

	const COMPACT_PROMPT = 'Summarise our conversation so far in under 200 words so a fresh chat can continue from it. Keep decisions, file names, commands that mattered and open tasks. Do not change any file.';
	const LEARN_PROMPT = 'Review this conversation and list, as short bullet points I can save as notes: what you learned about this project, my preferences, and mistakes to avoid next time. Do not change any file.';

	/** `/name rest` -> { name, arg } for a built-in command, otherwise null. */
	function parse(text) {
		const match = /^\/([a-z-]+)(?:\s+([\s\S]*))?$/.exec(String(text || '').trim());
		if (!match || !LIST.some(command => command.id === match[1])) return null;
		return { name: match[1], arg: (match[2] || '').trim() };
	}

	function grillPrompt(topic) {
		return `Grill me on ${topic}. Ask me one question at a time, wait for my answer, and keep going until the plan has no gaps. Start with the question that matters most.`;
	}

	/** Context line put into the fresh chat after /compact. */
	function carryOver(summary) {
		return `Context from my earlier chat:\n${String(summary).trim()}\n\n`;
	}

	return { LIST, COMPACT_PROMPT, LEARN_PROMPT, parse, grillPrompt, carryOver };
}));

'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// "Improve prompt": one model turn that rewrites the draft. It runs in an empty folder in Plan Mode, so the
// model cannot read or change the project. The runtime is passed in, so this can be tested without one.

const MAX_PROMPT_CHARS = 10_000;
const MAX_RESULT_CHARS = 16_000;

const SYSTEM = [
	'You rewrite a developer\'s draft into a clearer prompt for a coding agent.',
	'Keep the same language and the same intent. Keep file names, commands, URLs and code exactly as written.',
	'State the goal, the scope, the constraints and how to check the result, only where the draft implies them. Do not invent requirements.',
	'Do not answer or carry out the request. Do not use tools.',
	'Reply with the rewritten prompt only, with no introduction and no code fence around it.'
].join('\n');

function clean(reply) {
	return String(reply || '')
		.replace(/^\s*```[a-z]*\n([\s\S]*?)\n```\s*$/i, '$1')
		.replace(/^\s*(here(?:'s| is)[^\n:]*|improved prompt)\s*:\s*\n+/i, '')
		.trim()
		.slice(0, MAX_RESULT_CHARS);
}

/** @param start the runtime's startTurn; options: { binary, cwd, provider, model, key, baseUrl } */
function enhance(start, options, draft) {
	const task = String(draft || '').trim();
	if (!task) return Promise.reject(new Error('Write something first.'));
	if (task.length > MAX_PROMPT_CHARS) return Promise.reject(new Error(`Keep the prompt under ${MAX_PROMPT_CHARS} characters.`));
	const payload = { task, system: SYSTEM, mode: 'plan' };
	if (options.key) payload.api_key = options.key;
	if (options.provider === 'custom') {
		payload.base_url = options.baseUrl;
		payload.custom_keyless = !options.key;
	}
	return new Promise((resolve, reject) => {
		let reply = '';
		let failure = '';
		start(
			{ binary: options.binary, cwd: options.cwd, provider: options.provider, model: options.model, resume: false, payload },
			event => {
				if (event.type === 'text_delta') reply += event.text || '';
				if (event.type === 'error') failure = event.message || 'The model call failed.';
				if (event.type === 'awaiting_approval') failure = 'The model tried to use a tool instead of rewriting.';
			},
			() => {
				const result = clean(reply);
				if (failure) reject(new Error(failure));
				else if (!result) reject(new Error('The model returned nothing.'));
				else resolve(result);
			}
		);
	});
}

module.exports = { enhance, clean, SYSTEM, MAX_PROMPT_CHARS };

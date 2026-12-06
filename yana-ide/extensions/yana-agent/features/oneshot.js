'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// Small side jobs that need one model reply and must not touch the project or the conversation: a side question about
// some selected text, and follow-up suggestions. They run in an empty folder in Plan Mode, like "Improve Prompt".
// The runtime is passed in, so this can be tested without one.

const MAX_QUOTE_CHARS = 6_000;
const MAX_QUESTION_CHARS = 1_000;
const MAX_CONTEXT_CHARS = 4_000;
const MAX_ANSWER_CHARS = 8_000;
const SUGGESTION_COUNT = 3;
const MAX_SUGGESTION_CHARS = 140;

const SIDE_SYSTEM = [
	'You answer a quick side question about a passage the user selected in a coding chat.',
	'Answer briefly and plainly, in the language of the question. Do not use tools and do not change anything.'
].join('\n');

const MAX_TRANSLATE_CHARS = 8_000;
const LANGUAGE_NAMES = { vi: 'Vietnamese', ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Chinese', es: 'Spanish', fr: 'French', de: 'German', tr: 'Turkish' };

const SUGGEST_SYSTEM = [
	`Suggest ${SUGGESTION_COUNT} short follow-up requests the user could send next to a coding agent, based on the exchange below.`,
	'Write each as a first-person request of at most 12 words, in the language the user wrote in.',
	'One per line. No numbering, no bullets, no quotes, no other text. Do not use tools.'
].join('\n');

function run(start, options, system, task) {
	const payload = { task, system, mode: 'plan' };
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
				if (event.type === 'awaiting_approval') failure = 'The model tried to use a tool.';
			},
			() => (failure ? reject(new Error(failure)) : resolve(reply.trim()))
		);
	});
}

async function askAside(start, options, quote, question) {
	const passage = String(quote || '').trim();
	const ask = String(question || '').trim();
	if (!passage || !ask) throw new Error('Select some text and write a question.');
	if (passage.length > MAX_QUOTE_CHARS) throw new Error(`Select less text (up to ${MAX_QUOTE_CHARS} characters).`);
	if (ask.length > MAX_QUESTION_CHARS) throw new Error(`Keep the question under ${MAX_QUESTION_CHARS} characters.`);
	const answer = await run(start, options, SIDE_SYSTEM, `Selected passage:\n"""\n${passage}\n"""\n\nQuestion: ${ask}`);
	if (!answer) throw new Error('The model returned nothing.');
	return answer.slice(0, MAX_ANSWER_CHARS);
}

function parseSuggestions(reply) {
	return String(reply || '')
		.split('\n')
		.map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^["'“”]+|["'“”]+$/g, '').trim())
		.filter(line => line && line.length <= MAX_SUGGESTION_CHARS)
		.slice(0, SUGGESTION_COUNT);
}

async function suggestNext(start, options, request, reply) {
	const asked = String(request || '').trim().slice(0, MAX_CONTEXT_CHARS);
	const answered = String(reply || '').trim().slice(-MAX_CONTEXT_CHARS);
	if (!asked || !answered) return [];
	return parseSuggestions(await run(start, options, SUGGEST_SYSTEM, `User asked:\n${asked}\n\nAgent replied:\n${answered}`));
}

// Translates the text a model wrote while it was thinking, so the person can read it in their language.
async function translate(start, options, text, language) {
	const source = String(text || '').trim();
	if (!source) throw new Error('Nothing to translate.');
	if (source.length > MAX_TRANSLATE_CHARS) throw new Error(`Too long to translate (up to ${MAX_TRANSLATE_CHARS} characters).`);
	const name = LANGUAGE_NAMES[String(language || 'en').toLowerCase().split('-')[0]] || 'English';
	const system = `Translate the user's text into ${name}. Keep code, file names, commands and proper names unchanged. Reply with the translation only. Do not use tools.`;
	const answer = await run(start, options, system, source);
	if (!answer) throw new Error('The model returned nothing.');
	return answer.slice(0, MAX_ANSWER_CHARS);
}

module.exports = { askAside, suggestNext, parseSuggestions, translate };

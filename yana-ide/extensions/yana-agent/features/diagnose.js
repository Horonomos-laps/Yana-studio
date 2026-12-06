'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// One-click check for the thinking translation: runtime, provider and a tiny round trip.
// Every message is scrubbed so an API key can never reach the panel.

const SECRET_SHAPES = [/sk-[A-Za-z0-9_-]{8,}/g, /AIza[0-9A-Za-z_-]{20,}/g, /Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, /[A-Za-z0-9_-]{32,}/g];
const MAX_DETAIL = 240;

function scrub(text) {
	let clean = String(text ?? '');
	for (const shape of SECRET_SHAPES) clean = clean.replace(shape, '[hidden]');
	return clean.length > MAX_DETAIL ? `${clean.slice(0, MAX_DETAIL - 1)}…` : clean;
}

const step = (name, ok, detail = '') => ({ name, ok, detail: scrub(detail) });

/**
 * @param {{ prepare: () => Promise<object>, roundTrip: (options: object) => Promise<string>, now?: () => number }} probe
 * Returns the steps in order; stops at the first failure because the later ones cannot work without it.
 */
async function run(probe) {
	const steps = [];
	let options;
	try {
		options = await probe.prepare();
		steps.push(step('Runtime and provider', true, [options.provider, options.model].filter(Boolean).join(' · ')));
	} catch (error) {
		steps.push(step('Runtime and provider', false, error.message));
		return steps;
	}
	const now = probe.now || Date.now;
	const started = now();
	try {
		const reply = await probe.roundTrip(options);
		steps.push(step('Round trip to the model', Boolean(String(reply || '').trim()), `${now() - started} ms`));
	} catch (error) {
		steps.push(step('Round trip to the model', false, error.message));
	}
	return steps;
}

module.exports = { run, scrub };

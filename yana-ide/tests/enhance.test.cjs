'use strict';
const assert = require('node:assert');
const { enhance, clean, MAX_PROMPT_CHARS } = require('../extensions/yana-agent/features/enhance');

const runtime = (events, seen = []) => (options, onEvent, done) => {
	seen.push(options);
	events.forEach(onEvent);
	done();
};
const options = { binary: 'rt', cwd: '/tmp/empty', provider: 'ollama', model: 'm' };

(async () => {
	const seen = [];
	const result = await enhance(runtime([{ type: 'text_delta', text: '```\nBetter: fix `a.js`\n```' }], seen), options, ' fix a.js ');
	assert.strictEqual(result, 'Better: fix `a.js`');
	assert.strictEqual(seen[0].payload.mode, 'plan');
	assert.strictEqual(seen[0].payload.task, 'fix a.js');
	assert.ok(!('api_key' in seen[0].payload));
	assert.strictEqual(clean('Here is the improved prompt:\n\nDo X'), 'Do X');
	for (const bad of ['', '   ', null, 'a'.repeat(MAX_PROMPT_CHARS + 1)]) await assert.rejects(enhance(runtime([]), options, bad));
	await assert.rejects(enhance(runtime([]), options, 'x'), /returned nothing/);
	await assert.rejects(enhance(runtime([{ type: 'error', message: 'no key' }]), options, 'x'), /no key/);
	await assert.rejects(enhance(runtime([{ type: 'text_delta', text: 'hi' }, { type: 'awaiting_approval' }]), options, 'x'), /tool/);
	console.log('enhance: PASS');
})().catch(error => { console.error(error); process.exit(1); });

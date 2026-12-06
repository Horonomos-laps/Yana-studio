'use strict';
const assert = require('node:assert');
const { askAside, suggestNext, parseSuggestions, translate } = require('../extensions/yana-agent/features/oneshot');

const runtime = (events, seen = []) => (options, onEvent, done) => {
	seen.push(options);
	events.forEach(onEvent);
	done();
};
const options = { binary: 'rt', cwd: '/tmp/empty', provider: 'ollama', model: 'm' };
const say = text => ({ type: 'text_delta', text });

(async () => {
	const seen = [];
	assert.strictEqual(await askAside(runtime([say(' It reads the file. ')], seen), options, 'readFileSync(p)', 'what does this do?'), 'It reads the file.');
	assert.strictEqual(seen[0].payload.mode, 'plan');
	assert.match(seen[0].payload.task, /readFileSync\(p\)/);
	assert.ok(!('api_key' in seen[0].payload));
	for (const [quote, question] of [['', 'q'], ['x', ''], [null, null], ['a'.repeat(6001), 'q'], ['x', 'q'.repeat(1001)]]) {
		await assert.rejects(askAside(runtime([say('a')]), options, quote, question));
	}
	await assert.rejects(askAside(runtime([]), options, 'x', 'q'), /returned nothing/);
	await assert.rejects(askAside(runtime([{ type: 'error', message: 'no key' }]), options, 'x', 'q'), /no key/);
	await assert.rejects(askAside(runtime([say('hi'), { type: 'awaiting_approval' }]), options, 'x', 'q'), /tool/);

	assert.deepStrictEqual(parseSuggestions('1. Add tests\n- Explain the diff\n"Run the build"\n\nfourth line\n'), ['Add tests', 'Explain the diff', 'Run the build']);
	assert.deepStrictEqual(parseSuggestions('x'.repeat(141)), []);
	assert.deepStrictEqual(parseSuggestions(''), []);
	assert.deepStrictEqual(await suggestNext(runtime([say('Add tests\nShip it')]), options, 'fix bug', 'done'), ['Add tests', 'Ship it']);
	assert.deepStrictEqual(await suggestNext(runtime([say('x')]), options, '', 'done'), []);
	await assert.rejects(suggestNext(runtime([{ type: 'error', message: 'down' }]), options, 'a', 'b'), /down/);
	const seenTranslate = [];
	assert.strictEqual(await translate(runtime([say(' Xin chào ')], seenTranslate), options, 'Hello', 'vi-VN'), 'Xin chào');
	assert.match(seenTranslate[0].payload.system, /Vietnamese/);
	assert.strictEqual(seenTranslate[0].payload.mode, 'plan');
	assert.match((await (async () => { const s = []; await translate(runtime([say('x')], s), options, 'a', 'zz'); return s[0].payload.system; })()), /English/);
	for (const bad of ['', '   ', null, 'a'.repeat(8001)]) await assert.rejects(translate(runtime([say('x')]), options, bad, 'vi'));
	await assert.rejects(translate(runtime([]), options, 'hi', 'vi'), /returned nothing/);
	console.log('oneshot: PASS');
})().catch(error => { console.error(error); process.exit(1); });

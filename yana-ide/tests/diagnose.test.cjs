'use strict';
// features/diagnose.js: the thinking-translation check reports each step and never shows a key.
const assert = require('node:assert');
const path = require('node:path');
const { run, scrub } = require(path.join(__dirname, '../extensions/yana-agent/features/diagnose.js'));

(async () => {
	let clock = 1000;
	const good = await run({ prepare: async () => ({ provider: 'anthropic', model: 'm1' }), roundTrip: async () => { clock += 340; return 'Xin chao'; }, now: () => clock });
	assert.deepStrictEqual(good.map(step => [step.name, step.ok]), [['Runtime and provider', true], ['Round trip to the model', true]]);
	assert.strictEqual(good[0].detail, 'anthropic · m1');
	assert.strictEqual(good[1].detail, '340 ms');

	const noRuntime = await run({ prepare: async () => { throw new Error('yana-rt not found'); }, roundTrip: async () => { throw new Error('must not run'); } });
	assert.strictEqual(noRuntime.length, 1, 'stops at the first failure');
	assert.strictEqual(noRuntime[0].ok, false);

	const refused = await run({ prepare: async () => ({}), roundTrip: async () => { throw new Error('401 invalid key sk-ant-abcdefghijklmnop1234'); } });
	assert.strictEqual(refused[1].ok, false);
	assert.ok(!refused[1].detail.includes('sk-ant-abcdefghijklmnop1234'), 'a key is never shown');
	assert.match(refused[1].detail, /\[hidden\]/);

	const empty = await run({ prepare: async () => ({}), roundTrip: async () => '   ' });
	assert.strictEqual(empty[1].ok, false, 'an empty reply is a failure');

	assert.ok(scrub('Bearer abcdefghijklmnop1234567').includes('[hidden]'));
	assert.ok(scrub('x'.repeat(5000)).length <= 240, 'long messages are cut');
	assert.strictEqual(scrub(undefined), '');
	console.log('diagnose: PASS');
})().catch(error => { console.error(error); process.exit(1); });

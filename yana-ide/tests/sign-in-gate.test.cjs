'use strict';
// The sign-in gate: no account, no Yana Studio. Also runs the External Tools settings tab, which used to crash.
const assert = require('node:assert');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const ext = path.join(__dirname, '../extensions/yana-agent');
let user = null, listener, picks = [], shown = 0, ran = [];
const account = { current: async () => user, onDidChange: fn => { listener = fn; return { dispose() {} }; } };
const vscode = {
	ExtensionMode: { Production: 1, Test: 3 },
	window: {
		showErrorMessage: message => { throw new Error(message); },
		showInformationMessage: async (_title, options, signIn, quit) => {
			shown++;
			assert.strictEqual(options.modal, true, 'the whole window waits');
			const pick = picks.shift();
			return pick === 'signIn' ? signIn : pick === 'quit' ? quit : undefined;
		},
	},
	// Signing in works only when no further answer is queued: a queued one means this try failed.
	commands: { executeCommand: async id => { ran.push(id); if (id === 'yana.account.signIn' && !picks.length) user = { email: 'a@b.c' }; } },
};
const load = Module._load;
Module._load = function (id, ...rest) {
	if (id === 'vscode') return vscode;
	if (id === './account') return account;
	if (id === './language') return { getActiveLanguage: () => 'vi' };
	return load.call(this, id, ...rest);
};
const gate = require(path.join(ext, 'features/sign-in-gate.js'));
const reset = (who, answers) => { user = who; picks = answers; shown = 0; ran = []; };

(async () => {
	reset({ email: 'a@b.c' }, []);
	await gate.requireSignIn();
	assert.deepStrictEqual([shown, ran], [0, []], 'signed in: never asks, needs no network');

	reset(null, ['quit']);
	await gate.requireSignIn();
	assert.deepStrictEqual(ran, ['workbench.action.quit']);

	reset(null, [undefined]);
	await gate.requireSignIn();
	assert.deepStrictEqual(ran, ['workbench.action.quit'], 'closing the question quits too');

	reset(null, ['signIn', 'signIn']);
	await gate.requireSignIn();
	assert.deepStrictEqual([shown, ran], [2, ['yana.account.signIn', 'yana.account.signIn']], 'a failed sign-in asks again');

	reset(null, ['signIn']);
	await Promise.all([gate.requireSignIn(), gate.requireSignIn()]);
	assert.strictEqual(shown, 1, 'one question at a time');

	reset({ email: 'a@b.c' }, ['quit']);
	gate.activate({ extensionMode: 1, subscriptions: [] });
	await new Promise(resolve => setTimeout(resolve, 10));
	assert.strictEqual(shown, 0);
	user = null;
	listener();
	await new Promise(resolve => setTimeout(resolve, 10));
	assert.deepStrictEqual(ran, ['workbench.action.quit'], 'signing out closes the gate');

	const node = () => ({ append() {}, dataset: {}, style: {}, addEventListener() {} });
	const ui = new Proxy({ currentLang: 'en' }, { get: (target, key) => key in target ? target[key] : node });
	const window = { YanaUI: ui };
	vm.runInNewContext(fs.readFileSync(path.join(ext, 'media/settings-tabs.js'), 'utf8'), { window, document: { createElement: node, createElementNS: node, createTextNode: node } });
	const tool = { id: 'x', label: 'X', available: true, path: '/x', command: 'x' };
	const cards = window.YanaSettingsTabs.tools({ runtime: {}, discord: {}, externalTools: [tool, { ...tool, available: false }] });
	assert.strictEqual(cards.length, 3, 'the External Tools tab renders');
	console.log('sign-in-gate: PASS');
})().catch(error => { console.error(error); process.exit(1); });

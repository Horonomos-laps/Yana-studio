'use strict';
// features/effects.js dress(): gives a finished page the shared look without changing the page itself.
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');

const configuration = { 'effects.saver': false, 'effects.glow': true, 'effects.characters': false };
const fakeVscode = {
	workspace: { getConfiguration: () => ({ get: (key, fallback) => (key in configuration ? configuration[key] : fallback) }) },
	Uri: { joinPath: (_base, name) => ({ name }) },
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) { return request === 'vscode' ? 'vscode' : origResolve.call(this, request, ...rest); };
require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: fakeVscode };
const { dress, options } = require(path.join(__dirname, '../extensions/yana-agent/features/effects.js'));

const webview = { asWebviewUri: uri => `https://webview.test/${uri.name}` };
const page = `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-abc123';"><title>t</title></head>
<body class="x"><div id="app"></div><script nonce="abc123" src="page.js"></script></body></html>`;

const dressed = dress(page, webview, {});
assert.match(dressed, /<link rel="stylesheet" href="https:\/\/webview\.test\/fx\.css"><\/head>/, 'stylesheet goes in the head');
assert.match(dressed, /<body data-fx="[^"]*" class="x">/, 'switches go on the body, other attributes stay');
assert.ok(dressed.indexOf('page.js') < dressed.indexOf('fx-backdrop.js'), 'the page script keeps running first');
for (const name of ['ripple-core.js', 'horizon.js', 'fx-backdrop.js']) assert.ok(dressed.includes(`nonce="abc123" src="https://webview.test/${name}"`) || dressed.includes(name), name);
assert.strictEqual((dressed.match(/nonce="abc123"/g) || []).length, 4, 'the page script plus three more, all with the page nonce');

const carried = JSON.parse(/data-fx="([^"]*)"/.exec(dressed)[1].replace(/&quot;/g, '"'));
assert.deepStrictEqual(carried, options());
assert.strictEqual(carried.characters, false, 'a switch that is off is carried as off');

assert.strictEqual(dress('<html><head></head><body></body></html>', webview, {}), '<html><head></head><body></body></html>', 'no nonce: left as it is');

configuration['effects.saver'] = true;
const saved = options();
assert.deepStrictEqual([saved.saver, saved.glow, saved.characters, saved.wordmark, saved.companion], [true, false, false, false, false], 'Saver turns everything off');
console.log('effects-dress: PASS');

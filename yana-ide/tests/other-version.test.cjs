'use strict';
// Two Studio versions on one data folder break each other's pages. Runs the real source from the patch.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { stripTypeScriptTypes } = require('node:module');

const patch = fs.readFileSync(path.join(__dirname, '../patches/0014-one-version-at-a-time.patch'), 'utf8').replace(/\r\n/g, '\n');
const added = patch.split(/^diff --git /m).find(part => part.includes('yanaOtherVersion.ts b/'))
	.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++')).map(line => line.slice(1)).join('\n');
const source = stripTypeScriptTypes(added.replace(/^import .*$/gm, '').replace(/^export /gm, ''));

function load({ names = [], connect } = {}) {
	const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
	const scope = {
		promises: { readdir: async () => names },
		raceTimeout: promise => promise,
		timeout: pause,
		basename: path.posix.basename, dirname: path.posix.dirname, join: path.posix.join,
		ProxyChannel: { toService: channel => channel },
		connect
	};
	return new Function(...Object.keys(scope), `${source}\nreturn { otherVersionTexts, otherVersionHandles, findOtherVersion, quitAndWait };`)(...Object.values(scope));
}
const client = pid => ({ getChannel: () => ({ getMainProcessId: async () => pid }), dispose() {} });

test('Studio checks before it writes its lock file and opens a window', () => {
	assert.match(patch, /\+\t+await this\.waitForOtherVersion\(environmentMainService, productService\);\n\+\n \t+\/\/ Write a lockfile/);
});
test('only sockets of other versions count', () => {
	const { otherVersionHandles } = load();
	assert.deepStrictEqual(otherVersionHandles('/data/1.15-main.sock', ['1.14-main.sock', '1.15-main.sock', '1.14-shared.sock', 'code.lock', 'x-main.sock']), ['/data/1.14-main.sock']);
});
test('a socket left behind by a crash is ignored, a live one is found', async () => {
	const names = ['1.13-main.sock', '1.14-main.sock', '1.15-main.sock'];
	const live = async handle => { if (handle.includes('1.13')) { throw new Error('ECONNREFUSED'); } return client(4242); };
	assert.strictEqual(await load({ names, connect: live }).findOtherVersion('/data/1.15-main.sock'), 4242);
	assert.strictEqual(await load({ names, connect: async () => { throw new Error('ECONNREFUSED'); } }).findOtherVersion('/data/1.15-main.sock'), undefined);
});
test('the question is in the language of the Mac', () => {
	const { otherVersionTexts } = load();
	assert.strictEqual(otherVersionTexts(['vi-VN']).later, 'Để sau');
	assert.strictEqual(otherVersionTexts(['ko-KR']).later, '나중에');
	assert.strictEqual(otherVersionTexts(['fr-FR']).later, 'Later');
	assert.strictEqual(otherVersionTexts([]).later, 'Later');
});
test('quitting is a normal quit and is never forced', { skip: process.platform === 'win32' }, async () => {
	const { quitAndWait } = load();
	const start = code => new Promise(resolve => { const child = spawn(process.execPath, ['-e', code]); child.stdout.once('data', () => resolve(child)); });
	const polite = await start(`process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000); console.log('up')`);
	assert.strictEqual(await quitAndWait(polite.pid, 5000), true);
	const busy = await start(`process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('up')`);
	assert.strictEqual(await quitAndWait(busy.pid, 600), false);
	assert.strictEqual(busy.exitCode, null, 'still running');
	busy.kill('SIGKILL');
});

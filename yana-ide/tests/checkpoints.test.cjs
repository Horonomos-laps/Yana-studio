'use strict';
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('../extensions/yana-agent/features/checkpoints');

(async () => {
	const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yana-cp-')));
	const storage = path.join(base, 'storage');
	const root = path.join(base, 'project');
	fs.mkdirSync(path.join(root, 'src'), { recursive: true });
	// The project has its own git repository, which must stay untouched.
	execFileSync('/usr/bin/git', ['init', '-q'], { cwd: root });
	const write = (name, text) => fs.writeFileSync(path.join(root, name), text);
	write('src/a.txt', 'one\n');
	write('keep.txt', 'keep\n');
	write('.env', 'SECRET=1\n');

	const id = await cp.snapshot(storage, root, 'turn 1');
	assert.match(id, /^[0-9a-f]{40}$/);
	assert.ok(!cp.storeFor(storage, root).startsWith(root), 'store lives outside the project');

	write('src/a.txt', 'two\n');
	write('new file.txt', 'made by the agent\n');
	fs.rmSync(path.join(root, 'keep.txt'));
	write('.env', 'SECRET=2\n');

	const changed = await cp.changes(storage, root, id);
	assert.deepStrictEqual(changed.map(file => [file.path, file.status]).sort((a, b) => a[0].localeCompare(b[0])), [
		['keep.txt', 'deleted'],
		['new file.txt', 'added'],
		['src/a.txt', 'modified'],
	]);
	const byPath = Object.fromEntries(changed.map(file => [file.path, file]));
	assert.deepStrictEqual([byPath['src/a.txt'].added, byPath['src/a.txt'].removed], [1, 1]);
	assert.deepStrictEqual([byPath['new file.txt'].added, byPath['new file.txt'].removed], [1, 0]);
	assert.deepStrictEqual([byPath['keep.txt'].added, byPath['keep.txt'].removed], [0, 1]);
	const lines = await cp.patch(storage, root, id, 'src/a.txt');
	assert.deepStrictEqual(lines.filter(line => /^[-+]/.test(line)), ['-one', '+two']);
	assert.ok(lines[0].startsWith('@@'));
	for (const bad of ['', '../x', '/etc/passwd', '--stat', 'nope.txt']) assert.deepStrictEqual(await cp.patch(storage, root, id, bad), [], bad);
	assert.deepStrictEqual(await cp.patch(storage, root, 'HEAD', 'src/a.txt'), []);
	assert.strictEqual(await cp.fileAt(storage, root, id, 'src/a.txt'), 'one\n');
	assert.strictEqual(await cp.fileAt(storage, root, id, '../outside'), '');
	assert.strictEqual(await cp.fileAt(storage, root, id, 'nope.txt'), '');

	const redo = await cp.restore(storage, root, id);
	assert.strictEqual(fs.readFileSync(path.join(root, 'src/a.txt'), 'utf8'), 'one\n');
	assert.strictEqual(fs.readFileSync(path.join(root, 'keep.txt'), 'utf8'), 'keep\n');
	assert.ok(!fs.existsSync(path.join(root, 'new file.txt')));
	assert.strictEqual(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'SECRET=2\n', 'secret files are never recorded or restored');
	assert.ok(fs.existsSync(path.join(root, '.git', 'HEAD')), 'project git is kept');

	await cp.restore(storage, root, redo);
	assert.strictEqual(fs.readFileSync(path.join(root, 'src/a.txt'), 'utf8'), 'two\n', 'redo brings the turn back');

	for (const bad of ['', 'HEAD', 'a'.repeat(39), '--help', '; rm -rf /']) {
		assert.deepStrictEqual(await cp.changes(storage, root, bad), []);
		await assert.rejects(cp.restore(storage, root, bad));
	}
	assert.strictEqual(await cp.snapshot(storage, os.homedir()), undefined);
	assert.strictEqual(await cp.snapshot(storage, '/'), undefined);
	assert.strictEqual(await cp.snapshot(storage, path.join(base, 'missing')), undefined);

	fs.rmSync(base, { recursive: true, force: true });
	console.log('checkpoints: PASS');
})().catch(error => { console.error(error); process.exit(1); });

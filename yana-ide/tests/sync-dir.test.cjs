'use strict';
// scripts/sync-dir.mjs: the rsync stand-in for the Windows build.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
	const { plan, sync } = await import('../scripts/sync-dir.mjs');
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yana-sync-'));
	const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
	const list = dir => fs.readdirSync(dir, { recursive: true }).map(String).filter(name => fs.statSync(path.join(dir, name)).isFile()).sort();

	try {
		const src = path.join(root, 'src');
		const dest = path.join(root, 'dest');
		write(path.join(src, 'a.js'), 'a');
		write(path.join(src, 'sub', 'b.js'), 'b');
		write(path.join(src, '.claude', 'state.json'), 'local');
		write(path.join(dest, 'stale.js'), 'old');
		write(path.join(dest, 'a.js'), 'older a');

		sync([src, dest, '--exclude', '.claude/']);
		assert.deepStrictEqual(list(dest), [['a.js'], ['sub', 'b.js']].map(parts => path.join(...parts)).sort(), 'copied, stale file gone, .claude excluded');
		assert.strictEqual(fs.readFileSync(path.join(dest, 'a.js'), 'utf8'), 'a', 'an older copy is replaced');

		sync([src, dest]);
		assert.ok(fs.existsSync(path.join(dest, '.claude', 'state.json')), 'without --exclude everything comes along');
		sync([src, dest]);
		assert.strictEqual(list(dest).length, 3, 'running it again changes nothing');

		// refusals
		const home = path.join(root, 'home');
		for (const args of [[src], [src, path.parse(root).root], [src, home], [src, path.join(src, 'inner')], [path.join(src, 'sub'), src], [src, dest, '--include', 'x'], [src, dest, '--exclude']]) {
			assert.throws(() => plan(args, home), undefined, JSON.stringify(args));
		}
		assert.throws(() => sync([path.join(src, 'a.js'), path.join(root, 'out')]), /not a folder/);
		assert.ok(!fs.existsSync(path.join(root, 'out')) || fs.readdirSync(path.join(root, 'out')).length === 0, 'a bad source leaves no half result that matters');
		console.log('sync-dir: PASS');
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
})().catch(error => { console.error(error); process.exit(1); });

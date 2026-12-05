'use strict';
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const worktrees = require('../extensions/yana-agent/features/worktrees');

(async () => {
	assert.strictEqual(worktrees.slug('Sửa lỗi đăng nhập!'), 'sua-loi-dang-nhap');
	assert.strictEqual(worktrees.slug('로그인 수정'), '로그인-수정');
	assert.strictEqual(worktrees.slug('../../etc; rm -rf /'), 'etc-rm-rf');
	assert.strictEqual(worktrees.slug('--force'), 'force');
	assert.strictEqual(worktrees.slug(''), 'task');
	assert.ok(worktrees.slug('a'.repeat(65536)).length <= 40);

	const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yana-wt-')));
	const repo = path.join(base, 'app');
	fs.mkdirSync(repo);
	const git = args => execFileSync('/usr/bin/git', args, { cwd: repo });
	await assert.rejects(worktrees.create(repo, 'x'), /not a git repository/);
	git(['init', '-q']);
	await assert.rejects(worktrees.create(repo, 'x'), /no commit yet/);
	git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'one']);

	const first = await worktrees.create(repo, 'fix login');
	assert.deepStrictEqual(first, { folder: path.join(base, 'app-fix-login'), branch: 'yana/fix-login', dirty: false });
	assert.ok(fs.existsSync(path.join(first.folder, '.git')));
	fs.writeFileSync(path.join(repo, 'wip.txt'), 'not committed');
	const second = await worktrees.create(repo, 'fix login');
	assert.strictEqual(second.branch, 'yana/fix-login-2');
	assert.strictEqual(second.dirty, true);
	assert.ok(!fs.existsSync(path.join(second.folder, 'wip.txt')));

	fs.rmSync(base, { recursive: true, force: true });
	console.log('worktrees: PASS');
})().catch(error => { console.error(error); process.exit(1); });

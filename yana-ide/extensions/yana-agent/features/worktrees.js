'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// A parallel agent is a git worktree on its own branch, opened in its own window: it gets its own chat, approvals
// and checkpoints, and cannot overwrite the files of the window it came from. No `vscode` here, so it can be tested.

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const GIT = '/usr/bin/git';
const TIMEOUT_MS = 60_000;
const MAX_SLUG = 40;

function git(cwd, args) {
	return new Promise((resolve, reject) => {
		execFile(GIT, args, { cwd, timeout: TIMEOUT_MS }, (error, stdout, stderr) => {
			if (error) reject(new Error((stderr || error.message).trim().split('\n').pop().slice(0, 300)));
			else resolve(stdout.trim());
		});
	});
}

/** A short name safe for both a folder and a branch, from whatever the person typed (any language). */
function slug(task) {
	const plain = String(task || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').normalize('NFC');
	const cleaned = plain.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, MAX_SLUG).replace(/^-+|-+$/g, '');
	return cleaned || 'task';
}

/** Creates the worktree beside the repository. Returns { folder, branch, dirty }. */
async function create(workspace, task) {
	const top = await git(workspace, ['rev-parse', '--show-toplevel']).catch(() => {
		throw new Error('This folder is not a git repository.');
	});
	await git(top, ['rev-parse', '--verify', 'HEAD']).catch(() => {
		throw new Error('The repository has no commit yet. Commit once first.');
	});
	const dirty = Boolean(await git(top, ['status', '--porcelain']));
	const base = slug(task);
	for (let n = 1; n <= 20; n += 1) {
		const name = n === 1 ? base : `${base}-${n}`;
		const folder = path.join(path.dirname(top), `${path.basename(top)}-${name}`);
		const branch = `yana/${name}`;
		const taken = fs.existsSync(folder) || await git(top, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(() => true, () => false);
		if (taken) continue;
		await git(top, ['worktree', 'add', '-q', '-b', branch, folder]);
		return { folder, branch, dirty };
	}
	throw new Error('Too many worktrees with this name.');
}

module.exports = { create, slug };

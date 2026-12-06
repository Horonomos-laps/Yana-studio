'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// Per-turn checkpoints: before each chat turn the project folder is recorded in a separate, hidden git store, so
// everything the agent changed during the turn (file writes and commands alike) can be reviewed and undone.
// The project's own .git is never touched: the store lives outside the project, under the extension's storage.
// No `vscode` here, so it can be tested.

const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const GIT = '/usr/bin/git';
const TIMEOUT_MS = 30_000; // a folder too big to record in this time gets no checkpoint
const MAX_OUTPUT = 16 * 1024 * 1024;
const MAX_FILES_LISTED = 200;
const MAX_PATCH_LINES = 400; // an inline diff longer than this is cut; the full one opens in the editor
const HASH = /^[0-9a-f]{40}$/;
// Never recorded: dependency folders, build output and secret files.
const EXCLUDES = ['node_modules/', '.venv/', 'venv/', 'target/', 'dist/', 'build/', '.next/', '.env', '.env.*', '*.pem', '*.key', '.DS_Store'];

function storeFor(storageDir, root) {
	const id = crypto.createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 16);
	return path.join(storageDir, 'checkpoints', id, 'git');
}

function git(store, root, args) {
	const env = { ...process.env, GIT_DIR: store, GIT_WORK_TREE: root, GIT_TERMINAL_PROMPT: '0' };
	for (const key of ['GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
	return new Promise((resolve, reject) => {
		execFile(GIT, args, { cwd: root, env, timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT }, (error, stdout, stderr) => {
			if (error) reject(new Error(`git ${args[0]}: ${(stderr || error.message).trim().slice(0, 300)}`));
			else resolve(stdout);
		});
	});
}

// A home folder or the disk root would copy far too much, and is never a project.
function usableRoot(root) {
	if (!root || !path.isAbsolute(root) || !fs.existsSync(root)) return false;
	const resolved = path.resolve(root);
	return resolved !== path.parse(resolved).root && resolved !== os.homedir();
}

async function ensureStore(store, root) {
	if (fs.existsSync(path.join(store, 'HEAD'))) return;
	fs.mkdirSync(store, { recursive: true });
	await git(store, root, ['init', '-q']);
	for (const [key, value] of [['user.name', 'Yana checkpoints'], ['user.email', 'checkpoints@yana.local'], ['core.autocrlf', 'false'], ['gc.auto', '0'], ['commit.gpgsign', 'false']]) {
		await git(store, root, ['config', key, value]);
	}
	fs.mkdirSync(path.join(store, 'info'), { recursive: true });
	fs.writeFileSync(path.join(store, 'info', 'exclude'), EXCLUDES.join('\n') + '\n');
}

/** Records the folder now. Returns the checkpoint id, or undefined when the folder cannot be recorded. */
async function snapshot(storageDir, root, label = 'checkpoint') {
	if (!usableRoot(root)) return undefined;
	const store = storeFor(storageDir, root);
	await ensureStore(store, root);
	await git(store, root, ['add', '-A', '--ignore-errors', '.']).catch(error => console.warn('checkpoint add:', error.message));
	await git(store, root, ['commit', '-q', '--allow-empty', '--no-verify', '-m', String(label).slice(0, 200)]);
	return (await git(store, root, ['rev-parse', 'HEAD'])).trim();
}

/** Files that differ between a checkpoint and the folder as it is now. */
async function changes(storageDir, root, id) {
	if (!HASH.test(id || '') || !usableRoot(root)) return [];
	const store = storeFor(storageDir, root);
	await git(store, root, ['add', '-A', '--ignore-errors', '.']).catch(error => console.warn('checkpoint add:', error.message));
	const out = await git(store, root, ['diff', '--cached', '--name-status', '--no-renames', '-z', id]);
	const parts = out.split('\0').filter(Boolean);
	const counts = new Map();
	const stat = (await git(store, root, ['diff', '--cached', '--numstat', '--no-renames', '-z', id])).split('\0').filter(Boolean);
	for (const entry of stat) {
		const [added, removed, ...rest] = entry.split('\t');
		counts.set(rest.join('\t'), { added: Number(added) || 0, removed: Number(removed) || 0, binary: added === '-' });
	}
	const files = [];
	for (let i = 0; i + 1 < parts.length && files.length < MAX_FILES_LISTED; i += 2) {
		const status = parts[i] === 'A' ? 'added' : parts[i] === 'D' ? 'deleted' : 'modified';
		files.push({ path: parts[i + 1], status, ...(counts.get(parts[i + 1]) || { added: 0, removed: 0, binary: false }) });
	}
	return files;
}

/** The changes of one file since a checkpoint, as diff lines (header removed). Binary files give []. */
async function patch(storageDir, root, id, relative) {
	const bad = !HASH.test(id || '') || !relative || path.isAbsolute(relative) || relative.startsWith('-') || relative.split(/[\\/]/).includes('..');
	if (bad || !usableRoot(root)) return [];
	const store = storeFor(storageDir, root);
	const out = await git(store, root, ['diff', '--cached', '--no-color', '--no-renames', '--unified=3', id, '--', relative.split(path.sep).join('/')]);
	const lines = out.split('\n');
	const first = lines.findIndex(line => line.startsWith('@@'));
	if (first < 0) return [];
	const body = lines.slice(first).filter(line => !line.startsWith('\\ No newline'));
	if (body.at(-1) === '') body.pop();
	return body.length > MAX_PATCH_LINES ? [...body.slice(0, MAX_PATCH_LINES), `… ${body.length - MAX_PATCH_LINES} more lines, open the file to see them`] : body;
}

/** Puts the folder back as it was at the checkpoint. Records the current state first and returns its id (for redo). */
async function restore(storageDir, root, id) {
	if (!HASH.test(id || '')) throw new Error('unknown checkpoint');
	if (!usableRoot(root)) throw new Error('this folder has no checkpoints');
	const store = storeFor(storageDir, root);
	const before = await snapshot(storageDir, root, 'before restore');
	await git(store, root, ['cat-file', '-e', `${id}^{commit}`]);
	// Moves tracked files to the checkpoint: changed files go back, files made after it are removed.
	await git(store, root, ['reset', '-q', '--hard', id]);
	return before;
}

/** A file's content at a checkpoint, or '' when it did not exist then. */
async function fileAt(storageDir, root, id, relative) {
	if (!HASH.test(id || '') || !relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) return '';
	return git(storeFor(storageDir, root), root, ['show', `${id}:${relative.split(path.sep).join('/')}`]).catch(() => '');
}

module.exports = { snapshot, changes, patch, restore, fileAt, storeFor };

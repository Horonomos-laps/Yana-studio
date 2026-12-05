'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// Skills for the composer's "/" list, the same way the Yana app does it: a message starting "/name" sends that
// SKILL.md as extra instructions for the turn. No `vscode` here, so it can be tested.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_SKILL_CHARS = 24_000; // same cap as the Yana app
const HEAD_BYTES = 2048; // front matter sits at the top
const MAX_DESCRIPTION_CHARS = 160;

// Project folders win over the user's own when two skills share a name.
function folders(workspace, home = os.homedir()) {
	const own = workspace ? [path.join(workspace, 'core', 'skills'), path.join(workspace, '.claude', 'skills')] : [];
	return [...own, path.join(home, '.claude', 'skills')];
}

function readHead(file) {
	const handle = fs.openSync(file, 'r');
	try {
		const buffer = Buffer.alloc(HEAD_BYTES);
		return buffer.toString('utf8', 0, fs.readSync(handle, buffer, 0, HEAD_BYTES, 0));
	} finally {
		fs.closeSync(handle);
	}
}

function description(head) {
	const lines = head.split(/\r?\n/);
	const at = lines.findIndex(line => line.startsWith('description:'));
	if (at < 0) return '';
	let value = lines[at].slice('description:'.length).trim();
	if (/^[>|][+-]?$/.test(value)) value = (lines[at + 1] || '').trim(); // YAML block: first line is enough
	return value.replace(/^["']|["']$/g, '').slice(0, MAX_DESCRIPTION_CHARS);
}

function entriesOf(folder) {
	try {
		return fs.readdirSync(folder);
	} catch {
		return []; // a folder that is not there simply has no skills
	}
}

function list(workspace, home) {
	const found = new Map();
	for (const folder of folders(workspace, home)) {
		for (const id of entriesOf(folder)) {
			const file = path.join(folder, id, 'SKILL.md');
			if (found.has(id) || /\s/.test(id) || !fs.existsSync(file)) continue;
			try {
				found.set(id, { id, file, description: description(readHead(file)) });
			} catch (error) {
				console.warn(`skill ${id} could not be read:`, error.message);
			}
		}
	}
	return [...found.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** The extra instructions for "/name ...", or '' when the message does not start with a known skill. */
function instructionsFor(message, workspace, home) {
	const name = /^\/(\S+)/.exec(message || '')?.[1];
	const skill = name && list(workspace, home).find(item => item.id === name);
	if (!skill) return '';
	const text = fs.readFileSync(skill.file, 'utf8').slice(0, MAX_SKILL_CHARS);
	return `Follow this Yana skill (${skill.id}) for this request:\n\n${text}`;
}

module.exports = { list, instructionsFor, MAX_SKILL_CHARS };

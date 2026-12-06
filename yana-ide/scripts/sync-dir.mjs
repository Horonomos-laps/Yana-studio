// SPDX-License-Identifier: GPL-3.0-only
// Makes DEST an exact copy of SRC, like `rsync -a --delete SRC/ DEST/`, for machines that have no rsync (the Windows build).
// Usage: node sync-dir.mjs SRC DEST [--exclude NAME]...
// It refuses paths it could do real harm with: a filesystem root, the home folder, or SRC and DEST inside one another.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function plan(argv, home = os.homedir()) {
	const [src, dest, ...rest] = argv;
	if (!src || !dest) throw new Error('usage: sync-dir.mjs SRC DEST [--exclude NAME]...');
	const excludes = new Set();
	for (let i = 0; i < rest.length; i += 2) {
		if (rest[i] !== '--exclude' || !rest[i + 1]) throw new Error(`unexpected argument: ${rest[i]}`);
		excludes.add(rest[i + 1].replace(/[\\/]+$/, ''));
	}
	const from = path.resolve(src);
	const to = path.resolve(dest);
	const inside = (outer, inner) => inner === outer || inner.startsWith(outer + path.sep);
	if (to === path.parse(to).root || to === path.resolve(home)) throw new Error(`refusing to replace ${to}`);
	if (inside(from, to) || inside(to, from)) throw new Error('source and destination must not contain one another');
	return { from, to, excludes };
}

export function sync(argv, home) {
	const { from, to, excludes } = plan(argv, home);
	if (!fs.statSync(from).isDirectory()) throw new Error(`not a folder: ${from}`);
	fs.rmSync(to, { recursive: true, force: true });
	fs.mkdirSync(to, { recursive: true });
	fs.cpSync(from, to, { recursive: true, filter: source => !excludes.has(path.basename(source)) || source === from });
}

if (import.meta.url === new URL(process.argv[1], 'file://').href || process.argv[1]?.endsWith('sync-dir.mjs')) {
	try {
		sync(process.argv.slice(2));
	} catch (error) {
		console.error(`[sync-dir] ${error.message}`);
		process.exit(1);
	}
}

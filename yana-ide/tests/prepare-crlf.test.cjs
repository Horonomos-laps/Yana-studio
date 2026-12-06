'use strict';
// prepare.sh must read its small data files the same with LF (macOS, Linux) and CRLF (what a Windows runner produces):
// a carriage return must never end up inside an extension name or the pinned commit. Also checks the workflow and
// .gitattributes keep line endings from being converted in the first place.
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = path.join(__dirname, '../..');
const prepare = path.join(repo, 'yana-ide/scripts/prepare.sh');
const script = fs.readFileSync(prepare, 'utf8');

// the lines of prepare.sh that read the data files, run as they are
const reader = [/^expected_commit=.*$/m, /^removed_extensions=\(\)[\s\S]*?^done < .*$/m].map(pattern => pattern.exec(script)?.[0]);
assert.ok(reader.every(Boolean), 'found the reader lines in prepare.sh');

const bash = spawnSync('bash', ['--version']);
if (bash.status !== 0) {
	console.log('prepare-crlf: SKIP (no bash on this machine)');
} else {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yana-crlf-'));
	try {
		for (const [label, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) {
			fs.writeFileSync(path.join(dir, 'removed-extensions.txt'), ['copilot', 'microsoft-authentication', '', 'theme-red'].join(eol) + eol);
			fs.writeFileSync(path.join(dir, 'upstream.lock'), ['repo=https://example.invalid/vscode.git', 'commit=0123456789abcdef', 'node=24.18.0'].join(eol) + eol);
			const program = `set -euo pipefail\nIDE_DIR='${dir}'\n${reader.join('\n')}\nprintf '%s\\n' "$expected_commit"\nprintf '%s\\n' "\${removed_extensions[@]}"`;
			const result = spawnSync('bash', ['-c', program], { encoding: 'utf8' });
			assert.strictEqual(result.status, 0, `${label}: ${result.stderr}`);
			assert.deepStrictEqual(result.stdout.split('\n').filter(Boolean), ['0123456789abcdef', 'copilot', 'microsoft-authentication', 'theme-red'], `${label}: clean values, no carriage returns, the blank line skipped`);
			assert.ok(!result.stdout.includes('\r'), `${label}: no carriage return in the output`);
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

// line endings are kept from the start
const workflow = fs.readFileSync(path.join(repo, '.github/workflows/yana-ide-windows.yml'), 'utf8');
const autocrlf = workflow.indexOf('core.autocrlf false');
const checkout = workflow.indexOf('actions/checkout@');
assert.ok(autocrlf > 0 && checkout > 0 && autocrlf < checkout, 'autocrlf is switched off before the first checkout');
const attributes = fs.readFileSync(path.join(repo, '.gitattributes'), 'utf8').split('\n');
for (const line of ['yana-ide/patches/*.patch text eol=lf', '*.sh text eol=lf', 'yana-ide/removed-extensions.txt text eol=lf', 'yana-ide/upstream.lock text eol=lf']) {
	assert.ok(attributes.includes(line), `.gitattributes has: ${line}`);
}
console.log('prepare-crlf: PASS');

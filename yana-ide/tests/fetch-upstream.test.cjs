'use strict';
// scripts/fetch-upstream.sh: gets the pinned Code-OSS commit and survives a busy GitHub (retries), tested without a network.
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const script = path.join(__dirname, '../scripts/fetch-upstream.sh');
const git = spawnSync('git', ['--version']);
const bash = spawnSync('bash', ['--version']);
if (git.status !== 0 || bash.status !== 0) {
	console.log('fetch-upstream: SKIP (needs git and bash)');
	process.exit(0);
}

const sh = (program, env = {}) => spawnSync('bash', ['-c', program], { encoding: 'utf8', env: { ...process.env, ...env } });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yana-fetch-'));
try {
	// retry(): works after failures, gives up after the limit, does not run again after success
	const counter = path.join(dir, 'count');
	// the counter must not be called n: retry() has a local n, and bash lets a called function change it
	const flaky = (failures) => `tries=0; flaky() { tries=$((tries+1)); echo $tries > '${counter}'; (( tries > ${failures} )); }`;
	let run = sh(`source '${script}'; ${flaky(2)}; rc=0; retry 4 0 flaky || rc=$?; echo "exit:$rc"; cat '${counter}'`);
	assert.match(run.stdout, /exit:0\n3\n/, 'succeeds on the third try');
	run = sh(`source '${script}'; ${flaky(99)}; rc=0; retry 3 0 flaky || rc=$?; echo "exit:$rc"; cat '${counter}'`);
	assert.match(run.stdout, /exit:1\n3\n/, 'gives up after 3 attempts');
	assert.match(run.stderr, /giving up after 3 attempts/);
	run = sh(`source '${script}'; ${flaky(0)}; rc=0; retry 5 0 flaky || rc=$?; echo "exit:$rc"; cat '${counter}'`);
	assert.match(run.stdout, /exit:0\n1\n/, 'one try when it works at once');

	// a local repository standing in for microsoft/vscode, and an ide folder with an upstream.lock pinning its commit
	const origin = path.join(dir, 'origin');
	fs.mkdirSync(origin);
	const inOrigin = args => spawnSync('git', ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { encoding: 'utf8' });
	inOrigin(['init', '-q']);
	fs.writeFileSync(path.join(origin, 'a.txt'), 'one');
	inOrigin(['add', '.']);
	inOrigin(['commit', '-q', '-m', 'one']);
	const commit = inOrigin(['rev-parse', 'HEAD']).stdout.trim();
	inOrigin(['config', 'uploadpack.allowAnySHA1InWant', 'true']);
	const ide = path.join(dir, 'ide');
	fs.mkdirSync(path.join(ide, 'scripts'), { recursive: true });
	fs.copyFileSync(script, path.join(ide, 'scripts/fetch-upstream.sh'));
	const lock = (eol, pin = commit) => fs.writeFileSync(path.join(ide, 'upstream.lock'), [`repo=file://${origin}`, `commit=${pin}`, 'node=24.18.0'].join(eol) + eol);
	const fetchInto = (name, extra = {}) => sh(`bash '${path.join(ide, 'scripts/fetch-upstream.sh')}' '${path.join(dir, name)}'`, { YANA_FETCH_WAIT: '0', ...extra });

	for (const [label, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) {
		lock(eol);
		const result = fetchInto(`out-${label}`, { YANA_UPSTREAM_REPO: `file://${origin}` });
		assert.strictEqual(result.status, 0, `${label}: ${result.stderr}`);
		assert.strictEqual(fs.readFileSync(path.join(dir, `out-${label}`, 'a.txt'), 'utf8'), 'one', `${label}: the files are there`);
		assert.strictEqual(spawnSync('git', ['-C', path.join(dir, `out-${label}`), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(), commit, `${label}: exactly the pinned commit`);
	}

	// a repository that already holds the commit needs no network: the origin can be gone
	lock('\n');
	const gone = fetchInto('out-LF', { YANA_UPSTREAM_REPO: `file://${path.join(dir, 'does-not-exist')}` });
	assert.strictEqual(gone.status, 0, gone.stderr);
	assert.match(gone.stdout, /no download needed/, 'it says it used what was there');
	assert.strictEqual(fs.readFileSync(path.join(dir, 'out-LF', 'a.txt'), 'utf8'), 'one');

	// the cache keeps only .git (run 7: 19,940 files missing): the checkout must put the files back, not trust the index
	const cached = path.join(dir, 'out-cached');
	fs.mkdirSync(cached);
	fs.cpSync(path.join(dir, 'out-LF', '.git'), path.join(cached, '.git'), { recursive: true });
	assert.ok(!fs.existsSync(path.join(cached, 'a.txt')), 'the test starts with no files, only .git');
	const restored = fetchInto('out-cached', { YANA_UPSTREAM_REPO: `file://${path.join(dir, 'does-not-exist')}` });
	assert.strictEqual(restored.status, 0, restored.stderr);
	assert.strictEqual(fs.readFileSync(path.join(cached, 'a.txt'), 'utf8'), 'one', 'the files come back from .git alone');

	// refusals: a pin that is not a full commit, and a pin the repository does not have
	lock('\n', 'main');
	run = fetchInto('out-bad', { YANA_UPSTREAM_REPO: `file://${origin}` });
	assert.notStrictEqual(run.status, 0);
	assert.match(run.stderr, /40-character commit/);
	lock('\n', 'f'.repeat(40));
	run = fetchInto('out-missing', { YANA_UPSTREAM_REPO: `file://${origin}`, YANA_FETCH_ATTEMPTS: '2' });
	assert.notStrictEqual(run.status, 0, 'a commit that does not exist fails');
	assert.match(run.stderr, /giving up after 2 attempts/, 'and it tried again before giving up');
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
console.log('fetch-upstream: PASS');

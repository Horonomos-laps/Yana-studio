'use strict';
// .github/workflows/yana-ide-windows.yml: guard rails for the Windows build, checked without running it.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.join(__dirname, '../..');
const workflow = fs.readFileSync(path.join(repo, '.github/workflows/yana-ide-windows.yml'), 'utf8');
const product = JSON.parse(fs.readFileSync(path.join(repo, 'yana-ide/product.overrides.json'), 'utf8'));

// It only ever runs when the owner starts it, and it never publishes anything.
const on = /^on:\n([\s\S]*?)\n\npermissions:/m.exec(workflow)?.[1] || '';
assert.match(on, /workflow_dispatch:/);
assert.ok(!/\b(push|pull_request|schedule|release|workflow_run):/.test(on), 'no automatic trigger');
assert.match(workflow, /^permissions:\n  contents: read$/m, 'read-only token by default');
assert.ok(!/action-gh-release|--clobber|gh release upload|gh release delete|gh release edit/.test(workflow), 'it never overwrites, edits or deletes a release');
// Writing is confined to one job that runs only when asked, and it creates a new release, never changes an old one.
const publish = /\n  publish:\n([\s\S]*)$/.exec(workflow)?.[1] || '';
assert.match(publish, /if: \$\{\{ inputs\.publish \}\}/, 'the publish job runs only on request');
assert.match(publish, /contents: write/);
assert.match(publish, /gh release view "win-v\$VERSION"[\s\S]*exit 1/, 'it refuses when the release already exists');
assert.match(publish, /gh release create "win-v\$VERSION"/, 'the Windows edition has its own win-v release');
assert.ok(!/app-v/.test(publish), 'it never touches the Mac app releases');
assert.strictEqual((workflow.match(/contents: write/g) || []).length, 1, 'write access appears once, in that job');
assert.strictEqual((workflow.match(/gh release create/g) || []).length, 1);
assert.match(workflow, /publish:\n        description:[\s\S]*?default: false/, 'publish is off by default');
assert.match(workflow, /default: 1\.1\.3/, 'same version as the Mac build');

// Every action is pinned to a commit.
for (const line of workflow.split('\n').filter(line => /^\s*(-\s+)?uses:/.test(line))) {
	assert.match(line, /uses:\s+[\w./-]+@[0-9a-f]{40}\b/, `unpinned action: ${line.trim()}`);
}

// Windows names come from the product, not from a guess.
assert.strictEqual(product.nameShort, 'Yana Studio');
assert.ok(workflow.includes(`"${product.nameShort}.exe"`), 'the check looks for the real executable name');
assert.ok(!workflow.includes('Code - OSS.exe'), 'no leftover upstream executable name');
assert.ok(product.win32DirName && product.win32AppUserModelId && product.win32MutexName, 'product has its Windows identity');

// The things the build must do, in order.
const order = ['Apply the Yana parts', 'Install Code-OSS dependencies', 'Put signtool.exe on the PATH', 'Build the Windows app', 'Install the office tools dependencies into the built app', 'Add yana-rt.exe', 'Check the build holds', 'Zip it'];
let at = -1;
for (const step of order) {
	const next = workflow.indexOf(`name: ${step}`);
	assert.ok(next > at, `step out of order or missing: ${step}`);
	at = next;
}
assert.match(workflow, /vscode-win32-x64-min/);
assert.match(workflow, /^    runs-on: windows-2022$/m, 'the build runs on the image that has Visual Studio 2022 (Code-OSS 1.141 does not accept 2026)');
assert.ok(!/runs-on: windows-latest/.test(workflow), 'windows-latest is Visual Studio 2026 now, which the Code-OSS preinstall rejects');
assert.match(workflow, /yana-rt-windows-x64\.exe/);
assert.match(workflow, /sha256/);
assert.match(workflow, /core\.longpaths true/);
assert.ok(!/swift|xcodebuild|yana-app/i.test(workflow.replace(/The Mac edition[^\n]*\n/, '').replace(/no Swift app/i, '')), 'no Swift app in the Windows build');

// Getting Code-OSS survives a busy GitHub: its own script (with retries), early give-up on a stalled line, a masked token
const getStep = /- name: Get Code-OSS at the pinned commit\n([\s\S]*?)\n      - name:/.exec(workflow)?.[1] || '';
assert.match(getStep, /bash yana-ide\/scripts\/fetch-upstream\.sh "\$VSCODE_DIR"/, 'it uses the retrying script');
assert.match(getStep, /GIT_HTTP_LOW_SPEED_LIMIT/);
assert.match(getStep, /GIT_HTTP_LOW_SPEED_TIME/);
assert.match(getStep, /::add-mask::\$auth/, 'the token header is masked');
assert.ok(!/echo[^\n]*GH_TOKEN|set -x/.test(getStep), 'the token is never echoed');
assert.ok(!/steps\.lock\.outputs\.(repo|commit)/.test(workflow), 'no leftover pinned-commit outputs');

// The Code-OSS repository is cached per pinned commit and saved only when it was not found
assert.match(workflow, /actions\/cache\/restore@[0-9a-f]{40}/);
assert.match(workflow, /actions\/cache\/save@[0-9a-f]{40}/);
assert.strictEqual((workflow.match(/key: code-oss-git-\$\{\{ hashFiles\('yana-ide\/upstream\.lock'\) \}\}/g) || []).length, 3, 'restore, save and the probe job all use the key made from upstream.lock');
assert.match(workflow, /^    if: \$\{\{ !inputs\.probe \}\}$/m, 'the build job is skipped in probe mode');
assert.match(workflow, /^    if: \$\{\{ inputs\.probe \}\}$/m, 'the probe job runs only in probe mode');
assert.match(workflow, /^      probe:\n(?:.*\n){1,4}?        default: false/m, 'probe is off by default');
assert.match(workflow, /if: steps\.code-oss-cache\.outputs\.cache-hit != 'true'/, 'it saves only after a miss');
assert.ok(workflow.indexOf('Restore the cached Code-OSS') < workflow.indexOf('Get Code-OSS at the pinned commit'), 'restore comes before the download');
assert.match(workflow, /GIT_HTTP_LOW_SPEED_TIME: '600'/, 'a silent connection gets ten minutes, not two');

// npm ci on Windows can lose a file-locking race (ENOTEMPTY, seen in run 5): scanner exclusions and a few tries
const scanner = /- name: Keep the virus scanner out of the build folders\n([\s\S]*?)\n      - name:/.exec(workflow)?.[1] || '';
assert.match(scanner, /continue-on-error: true/, 'the exclusion is a help, never a reason to stop');
assert.match(scanner, /Add-MpPreference -ExclusionPath 'C:\\v'/);
assert.ok(!/DisableRealtimeMonitoring|Set-MpPreference/.test(workflow), 'the scanner is not switched off, only the build folders are excluded');
const install = /- name: Install Code-OSS dependencies\n([\s\S]*?)\n      - name:/.exec(workflow)?.[1] || '';
assert.ok(!/for attempt in/.test(install), 'npm ci runs once: run 6 lost 73 minutes repeating a compile error three times');
assert.match(install, /--require C:\/yana-one-at-a-time\.cjs/, 'the Code-OSS installs run one at a time (the probe passed alone, the parallel run failed)');
assert.match(workflow, /os\.cpus = \(\) => real\.call\(os\)\.slice\(0, 1\);/, 'the preload makes Code-OSS see one cpu');
assert.match(workflow, /syncBuiltinESMExports/, 'import * as os needs the ESM view of os to follow the patch');
assert.match(install, /run: npm ci\s*$/);
const diagnosis = /- name: Show what the failed install left behind\n([\s\S]*?)\n      - name:/.exec(workflow)?.[1] || '';
assert.match(diagnosis, /if: failure\(\)/, 'it runs only after a failure');
assert.match(diagnosis, /node-addon-api/, 'it looks for the folder that holds napi.h');

// The office tools (11,506 files) are installed into the finished app: copying them in the build died with EMFILE in run 9
const officeStep = /- name: Install the office tools dependencies into the built app[^\n]*\n([\s\S]*?)\n      - name:/.exec(workflow)?.[1] || '';
assert.match(officeStep, /npm ci --prefix "\$office"/, 'it installs into the built app');
assert.match(officeStep, /resources\/app\/extensions\/yana-agent\/office/, 'in the folder the build made');
assert.ok(!/npm ci --prefix "\$VSCODE_DIR\/extensions\/yana-agent\/office"/.test(workflow), 'nothing installs the office tools before the build any more');
assert.match(workflow, /office\/node_modules\/@marp-team\/marp-cli\/package\.json/, 'the content check wants the office tools in the finished app');

// Code-OSS runs signtool.exe from the PATH while it patches the Windows binaries (run 10: spawn signtool.exe ENOENT)
const signtool = /- name: Put signtool\.exe on the PATH\n([\s\S]*?)\n      - name:/.exec(workflow)?.[1] || '';
assert.match(signtool, /Windows Kits\\10\\bin/, 'it looks in the Windows SDK');
assert.match(signtool, /GITHUB_PATH/, 'it puts the folder on the PATH for the build step');
assert.match(signtool, /throw /, 'a missing signtool stops the job with a clear message');

// Mac-only files must not ride along into the Windows zip: the job checks for them by name.
assert.match(workflow, /-name '\*darwin\*'/);

// The icon the prepare script copies exists and is a real .ico.
const ico = fs.readFileSync(path.join(repo, 'yana-ide/branding/yana.ico'));
assert.deepStrictEqual([...ico.subarray(0, 4)], [0, 0, 1, 0], 'ICO header');
assert.ok(ico.readUInt16LE(4) >= 6, 'several icon sizes');
console.log('windows-workflow: PASS');

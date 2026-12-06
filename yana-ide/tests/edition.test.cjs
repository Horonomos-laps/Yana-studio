'use strict';
// features/edition.js: what changes between the Mac build and the Windows build. macOS must answer as before.
const assert = require('node:assert');
const path = require('node:path');
const edition = require(path.join(__dirname, '../extensions/yana-agent/features/edition.js'));

// macOS: exactly what the code used before this module existed
assert.strictEqual(edition.stateDir('darwin', {}, '/Users/a'), '/Users/a/Library/Application Support/YanaApp');
assert.deepStrictEqual(edition.runtimeSearchDirs('darwin', {}, '/Users/a', undefined), ['/Users/a/.local/bin', '/Users/a/.cargo/bin', '/opt/homebrew/bin', '/usr/local/bin']);
assert.deepStrictEqual(edition.runtimeSearchDirs('darwin', {}, '/Users/a', '/App/Resources'), ['/Users/a/.local/bin', '/Users/a/.cargo/bin', '/opt/homebrew/bin', '/usr/local/bin', '/App/Resources/runtime']);
assert.strictEqual(edition.studioTagPattern('darwin').exec('studio-v1.2.3')[1], '1.2.3');
assert.strictEqual(edition.studioTagPattern('darwin').test('win-v1.2.3'), false);
assert.strictEqual(edition.studioDownloadLabel('darwin'), 'Download Installer (DMG / App)');
assert.strictEqual(edition.bundledInApp('darwin', '/Applications/Yana.app/Contents/Applications/Yana Studio.app/Contents/Resources/app'), true);
assert.strictEqual(edition.bundledInApp('darwin', '/Applications/Yana Studio.app/Contents/Resources/app'), false);
assert.strictEqual(edition.canInstallRuntimeByScript('darwin'), true);
assert.strictEqual(edition.canInstallRuntimeByScript('linux'), true);

// Windows
assert.strictEqual(edition.stateDir('win32', { APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'C:\\Users\\a'), 'C:\\Users\\a\\AppData\\Roaming\\YanaApp');
assert.strictEqual(edition.stateDir('win32', {}, 'C:\\Users\\a'), 'C:\\Users\\a\\AppData\\Roaming\\YanaApp', 'falls back when APPDATA is missing');
const win = edition.runtimeSearchDirs('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'C:\\Users\\a', 'C:\\Yana\\resources');
assert.strictEqual(win[0], 'C:\\Users\\a\\AppData\\Local\\Yana\\bin');
assert.ok(win.includes('C:\\Users\\a\\.cargo\\bin'));
assert.ok(win.some(dir => dir.startsWith('C:\\Yana\\resources') && dir.endsWith('runtime')), 'the folder next to the app is searched');
assert.ok(!win.some(dir => dir.startsWith('/')), 'no Mac or Linux folders on Windows');
assert.strictEqual(edition.studioTagPattern('win32').exec('win-v1.0.0')[1], '1.0.0');
assert.strictEqual(edition.studioTagPattern('win32').test('studio-v1.0.0'), false, 'Windows ignores the Mac release line');
assert.strictEqual(edition.studioDownloadLabel('win32'), 'Download ZIP');
assert.strictEqual(edition.bundledInApp('win32', 'C:\\Yana\\resources\\app'), false, 'a standalone Windows app updates itself');
assert.strictEqual(edition.canInstallRuntimeByScript('win32'), false);

// Linux keeps a sensible state folder
assert.strictEqual(edition.stateDir('linux', {}, '/home/a'), '/home/a/.local/state/YanaApp');
assert.strictEqual(edition.stateDir('linux', { XDG_STATE_HOME: '/x' }, '/home/a'), '/x/YanaApp');
console.log('edition: PASS');

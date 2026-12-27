'use strict';
// features/mac-update.js: the checks of the Mac in-app update and the folder swap itself (with small stand-in apps).
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ext = path.join(__dirname, '../extensions/yana-agent/features');
const update = require(path.join(ext, 'mac-update.js'));

const BASE = 'https://github.com/Horonomos-laps/Yana-studio/releases/download/ide-v1.1.5/';
const NAME = 'Yana-Studio-1.1.5-mac-arm64.zip';
const SHA = 'a'.repeat(64);
const zip = (extra = {}) => ({ name: NAME, size: 190000000, digest: `sha256:${SHA}`, browser_download_url: BASE + NAME, ...extra });
const sig = (extra = {}) => ({ name: `${NAME}.sig`, browser_download_url: `${BASE}${NAME}.sig`, ...extra });
const release = (extra = {}) => ({ tag_name: 'ide-v1.1.5', assets: [zip(), sig()], ...extra });

function makeApp(dir, version, { name = 'Yana Studio', link } = {}) {
	const app = path.join(dir, update.APP_NAME);
	fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
	fs.mkdirSync(path.join(app, 'Contents', 'Resources', 'app'), { recursive: true });
	fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'Yana Studio'), version);
	fs.writeFileSync(path.join(app, 'Contents', 'Resources', 'app', 'product.json'), JSON.stringify({ nameShort: name, yanaStudioVersion: version }));
	if (link) fs.symlinkSync(link, path.join(app, 'Contents', 'link'));
	return app;
}
const versionOf = app => fs.readFileSync(path.join(app, 'Contents', 'MacOS', 'Yana Studio'), 'utf8');

(async () => {
	// which asset
	assert.deepStrictEqual(update.pickAsset(release()), { version: '1.1.5', name: NAME, url: BASE + NAME, size: 190000000, sha256: SHA, signatureUrl: `${BASE}${NAME}.sig` });
	for (const [why, bad] of [
		['the Yana app release', release({ tag_name: 'app-v1.1.5' })],
		['a draft', release({ draft: true })],
		['a prerelease', release({ prerelease: true })],
		['no signature', release({ assets: [zip()] })],
		['no digest', release({ assets: [zip({ digest: null }), sig()] })],
		['another version in the name', release({ tag_name: 'ide-v1.1.6' })],
		['another address', release({ assets: [zip({ browser_download_url: `https://evil.example/${NAME}` }), sig()] })],
		['a signature from another address', release({ assets: [zip(), sig({ browser_download_url: 'https://evil.example/x.sig' })] })],
		['too large', release({ assets: [zip({ size: 900 * 1024 * 1024 }), sig()] })],
		['nothing', null]
	]) assert.strictEqual(update.pickAsset(bad), null, why);

	// signature: a throwaway key stands in for the release key
	const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
	const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
	const signatureBase64 = crypto.sign(null, Buffer.from(`yana-update-v1\n${NAME}\n${SHA}\n`), privateKey).toString('base64');
	const signed = { name: NAME, sha256: SHA, signatureBase64, publicKey: raw };
	assert.strictEqual(update.verifySignature(signed), true);
	assert.strictEqual(update.verifySignature({ ...signed, sha256: 'b'.repeat(64) }), false, 'another file');
	assert.strictEqual(update.verifySignature({ ...signed, name: 'Yana-Studio-1.1.4-mac-arm64.zip' }), false, 'another version');
	assert.strictEqual(update.verifySignature({ ...signed, publicKey: undefined }), false, 'another key than the release key');
	assert.strictEqual(Buffer.from(update.PUBLIC_KEY, 'base64').length, 32);
	const packaging = fs.readFileSync(path.join(__dirname, '../../yana-app/scripts/package.sh'), 'utf8');
	assert.ok(packaging.includes(update.PUBLIC_KEY), 'the same key as the updates of the Yana app');

	// where it may replace itself
	const root = '/Contents/Resources/app';
	assert.strictEqual(update.installFrom(`/Applications/Yana Studio.app${root}`), '/Applications/Yana Studio.app');
	for (const bad of [`/Volumes/Yana Studio 1.1.4/Yana Studio.app${root}`, `/private/var/folders/x/AppTranslocation/1/d/Yana Studio.app${root}`, `/Applications/Yana.app/Contents/Applications/Yana Studio.app${root}`, '/src/vscode', '']) assert.strictEqual(update.installFrom(bad), '', bad);

	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yana mac update-'));
	const dir = name => { const made = path.join(tmp, name); fs.mkdirSync(made); return made; };
	try {
		// unpacked app
		assert.strictEqual(await update.checkUnpacked(makeApp(dir('good'), '1.1.5', { link: 'MacOS' }), '1.1.5'), '');
		assert.match(await update.checkUnpacked(makeApp(dir('old'), '1.1.4'), '1.1.5'), /1\.1\.4 is not 1\.1\.5/);
		assert.match(await update.checkUnpacked(makeApp(dir('other'), '1.1.5', { name: 'Code' }), '1.1.5'), /not Yana Studio/);
		assert.match(await update.checkUnpacked(makeApp(dir('absolute'), '1.1.5', { link: '/etc' }), '1.1.5'), /leads outside/);
		assert.match(await update.checkUnpacked(makeApp(dir('dots'), '1.1.5', { link: '../../x' }), '1.1.5'), /leads outside/);
		assert.match(await update.checkUnpacked(path.join(tmp, 'none'), '1.1.5'), /missing/);

		// the swap, on a Mac only; "open" is replaced so nothing starts
		if (process.platform === 'darwin') {
			const swap = (name, prepare = () => {}) => {
				const home = dir(name), work = path.join(home, '.yana-update-1'), log = path.join(home, 'log');
				fs.mkdirSync(path.join(home, '.Trash')); fs.mkdirSync(work);
				const install = makeApp(home, '1.1.4'); makeApp(work, '1.1.5'); prepare(work);
				const script = path.join(work, 'swap.sh');
				assert.ok(update.SWAP_SCRIPT.includes('/usr/bin/open "$install"'));
				fs.writeFileSync(script, update.SWAP_SCRIPT.replace('/usr/bin/open "$install"', 'echo "opened $install" >> "$log"'));
				spawnSync('/bin/bash', [script, install, work, log], { env: { HOME: home, PATH: process.env.PATH } });
				return { install, work, log: fs.readFileSync(log, 'utf8'), trash: fs.readdirSync(path.join(home, '.Trash')) };
			};
			const done = swap('swap');
			assert.strictEqual(versionOf(done.install), '1.1.5');
			assert.ok(!fs.existsSync(done.work), 'the work folder is gone');
			assert.strictEqual(done.trash.length, 1, 'the old version is in the Trash');
			assert.match(done.log, /new version in place[\s\S]*opened/);
			const failed = swap('failed', work => fs.renameSync(path.join(work, update.APP_NAME), path.join(work, 'gone')));
			assert.strictEqual(versionOf(failed.install), '1.1.4', 'the old version is put back');
			assert.match(failed.log, /put back[\s\S]*opened/);
		}
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}

	const runner = fs.readFileSync(path.join(ext, 'mac-update-run.js'), 'utf8');
	assert.ok(!/shell:\s*true|\bexec\(|execSync/.test(runner), 'no command line is built');
	assert.deepStrictEqual(update.appEnvironment({ HOME: '/h', ELECTRON_RUN_AS_NODE: '1', VSCODE_PID: '2' }), { HOME: '/h' });
	assert.match(runner, /spawn\('\/bin\/bash'.*env: update\.appEnvironment\(\)/, 'the new Studio does not inherit ELECTRON_RUN_AS_NODE');
	const order = ['verifySignature(', 'download({', 'checkUnpacked(', "'--verify'", 'w.ready('].map(step => runner.indexOf(step));
	assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), 'signature, download, contents and seal come before the restart question');
	assert.match(fs.readFileSync(path.join(ext, 'updates.js'), 'utf8'), /installFrom\(vscode\.env\.appRoot\)\) \{\s*await require\('\.\/mac-update-run'\)\.offer/);
	console.log('mac-update: PASS');
})().catch(error => { console.error(error); process.exit(1); });

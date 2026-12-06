'use strict';
// features/win-update.js: the safety checks of the Windows in-app update, tested on any machine.
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const update = require(path.join(__dirname, '../extensions/yana-agent/features/win-update.js'));

const BASE = 'https://github.com/Horonomos-laps/Yana-studio/releases/download/win-v1.1.3/';
const SHA = 'a'.repeat(64);
const zip = (extra = {}) => ({ name: 'Yana-Studio-1.1.3-win-x64.zip', size: 190000000, digest: `sha256:${SHA}`, browser_download_url: `${BASE}Yana-Studio-1.1.3-win-x64.zip`, ...extra });
const release = (extra = {}) => ({ tag_name: 'win-v1.1.3', assets: [zip()], ...extra });

(async () => {
	// versions
	assert.strictEqual(update.compareVersions('1.1.3', '1.1.2'), 1);
	assert.strictEqual(update.compareVersions('1.1.3', '1.1.3'), 0);
	assert.strictEqual(update.compareVersions('1.1.9', '1.1.10'), -1, 'numbers, not text');
	assert.strictEqual(update.compareVersions('2.0.0', '1.99.99'), 1);

	// which asset
	const picked = update.pickAsset(release());
	assert.deepStrictEqual([picked.version, picked.name, picked.size, picked.sha256, picked.signatureUrl], ['1.1.3', 'Yana-Studio-1.1.3-win-x64.zip', 190000000, SHA, '']);
	assert.strictEqual(update.pickAsset(release({ assets: [zip(), { name: 'Yana-Studio-1.1.3-win-x64.zip.sig', browser_download_url: `${BASE}Yana-Studio-1.1.3-win-x64.zip.sig` }] })).signatureUrl, `${BASE}Yana-Studio-1.1.3-win-x64.zip.sig`);
	for (const [why, bad] of [
		['not a Windows release', release({ tag_name: 'app-v1.1.3' })],
		['a release candidate', release({ tag_name: 'win-v1.1.3-rc1' })],
		['a draft', release({ draft: true })],
		['a prerelease', release({ prerelease: true })],
		['no assets', release({ assets: [] })],
		['no digest', release({ assets: [zip({ digest: undefined })] })],
		['a digest that is not sha256', release({ assets: [zip({ digest: 'md5:abc' })] })],
		['a zip from another address', release({ assets: [zip({ browser_download_url: 'https://evil.example/Yana-Studio-1.1.3-win-x64.zip' })] })],
		['a zip from another release tag', release({ assets: [zip({ browser_download_url: BASE.replace('win-v1.1.3', 'win-v9.9.9') + 'Yana-Studio-1.1.3-win-x64.zip' })] })],
		['a zip whose version is not the tag', release({ assets: [zip({ name: 'Yana-Studio-1.1.4-win-x64.zip', browser_download_url: `${BASE}Yana-Studio-1.1.4-win-x64.zip` })] })],
		['a Mac file', release({ assets: [zip({ name: 'Yana-1.1.3.dmg', browser_download_url: `${BASE}Yana-1.1.3.dmg` })] })],
		['a size of zero', release({ assets: [zip({ size: 0 })] })],
		['a size above the cap', release({ assets: [zip({ size: update.MAX_ZIP_BYTES + 1 })] })],
	]) assert.strictEqual(update.pickAsset(bad), null, why);
	assert.strictEqual(update.pickAsset(null), null);

	// addresses
	assert.strictEqual(update.isAllowedDownloadUrl(`${BASE}x.zip`), true);
	assert.strictEqual(update.isAllowedDownloadUrl('https://objects.githubusercontent.com/abc'), true);
	for (const url of ['http://github.com/x', 'https://github.com.evil.example/x', 'https://evil.example/github.com', 'https://user:pw@github.com/x', 'file:///C:/x.zip', 'ftp://github.com/x', '', 'not a url']) assert.strictEqual(update.isAllowedDownloadUrl(url), false, url);

	// signatures
	const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
	const pem = publicKey.export({ type: 'spki', format: 'pem' });
	const b64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
	const sign = (name, sha) => crypto.sign(null, update.signedMessage(name, sha), privateKey).toString('base64');
	const good = sign('Yana-Studio-1.1.3-win-x64.zip', SHA);
	assert.strictEqual(update.verifySignature({ name: 'Yana-Studio-1.1.3-win-x64.zip', sha256: SHA, signatureBase64: good, publicKey: pem }), true, 'PEM key');
	assert.strictEqual(update.verifySignature({ name: 'Yana-Studio-1.1.3-win-x64.zip', sha256: SHA, signatureBase64: good, publicKey: b64 }), true, 'base64 key');
	assert.strictEqual(update.verifySignature({ name: 'Yana-Studio-1.1.4-win-x64.zip', sha256: SHA, signatureBase64: good, publicKey: pem }), false, 'a signature for another name');
	assert.strictEqual(update.verifySignature({ name: 'Yana-Studio-1.1.3-win-x64.zip', sha256: 'b'.repeat(64), signatureBase64: good, publicKey: pem }), false, 'a signature for other content');
	const stranger = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
	assert.strictEqual(update.verifySignature({ name: 'Yana-Studio-1.1.3-win-x64.zip', sha256: SHA, signatureBase64: good, publicKey: stranger }), false, 'a different key');
	for (const bad of ['', 'not base64!!', 'AAAA']) assert.strictEqual(update.verifySignature({ name: 'x', sha256: SHA, signatureBase64: bad, publicKey: pem }), false, `junk signature ${bad}`);
	assert.strictEqual(update.verifySignature({ name: 'x', sha256: SHA, signatureBase64: good, publicKey: 'junk' }), false, 'junk key');
	const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' });
	assert.strictEqual(update.verifySignature({ name: 'x', sha256: SHA, signatureBase64: good, publicKey: rsa }), false, 'only Ed25519 keys');

	// install folder
	assert.strictEqual(update.installDirFrom('C:\\Apps\\Yana Studio\\resources\\app', 'C:\\Apps\\Yana Studio\\Yana Studio.exe'), 'C:\\Apps\\Yana Studio');
	assert.strictEqual(update.installDirFrom('C:\\Apps\\Yana Studio\\resources\\app', 'C:\\Apps\\Other\\Yana Studio.exe'), '', 'exe and app must agree');
	assert.strictEqual(update.installDirFrom('C:\\Apps\\Yana Studio\\resources\\app', 'C:\\Apps\\Yana Studio\\Code.exe'), '', 'only the Yana Studio exe');

	// paths handed to the script
	for (const ok of ['C:\\Users\\Vũ Văn Tâm\\AppData\\Local\\Yana\\Yana Studio', 'D:\\Dự án\\Yana Studio.new']) assert.strictEqual(update.isPlainWindowsPath(ok), true, ok);
	for (const bad of ['', 'relative\\path', '/unix/path', 'C:\\a\\..\\b', 'C:\\a"b', "C:\\a'b", 'C:\\a\nb', 'C:\\a`b', 'C:\\a$env:TEMP', 'C:\\a%TEMP%', 'C:\\a;calc', 'C:\\a&calc', 'C:\\a|b', 'C:\\' + 'x'.repeat(300), '\\\\server\\share\\x']) assert.strictEqual(update.isPlainWindowsPath(bad), false, JSON.stringify(bad));
	const args = update.swapArguments({ install: 'C:\\Apps\\Yana Studio', staging: 'C:\\Apps\\Yana Studio.new', logFile: 'C:\\Users\\a\\AppData\\Local\\Yana\\update.log', scriptFile: 'C:\\Users\\a\\AppData\\Local\\Yana\\swap.ps1' });
	assert.deepStrictEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File']);
	assert.ok(args.includes('Yana Studio.exe') && args.indexOf('-Install') >= 0);
	assert.throws(() => update.swapArguments({ install: 'C:\\a"; calc; "', staging: 'C:\\b', logFile: 'C:\\c', scriptFile: 'C:\\d' }), /unsafe path/);

	// the swap script: fixed text that takes everything as parameters
	const script = update.SWAP_SCRIPT;
	assert.match(script, /^param\(/);
	for (const must of ['Rename-Item', 'Move-Item', 'Restore', 'Start-Process', 'data', '.old', 'did not close in time']) assert.ok(script.includes(must), `script has ${must}`);
	assert.ok(!/Invoke-Expression|iex |DownloadString|Invoke-WebRequest|Invoke-RestMethod|curl|wget|-EncodedCommand|FromBase64String/i.test(script), 'the script does no network and no dynamic code');
	assert.ok(!/\$\{|`/.test(script), 'no template leftovers in the script');
	assert.deepStrictEqual([...script.matchAll(/Remove-Item -LiteralPath (\$\w+)/g)].map(match => match[1]), ['$backup', '$Install'], 'it deletes only the old backup and, after a failed swap, the half-placed new folder');
	assert.ok(!/Remove-Item[^\n]*\$Staging/.test(script), 'it never deletes the staged copy before it is in place');

	// downloads with a fake network
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yana-upd-'));
	try {
		const bytes = crypto.randomBytes(5000);
		const sha = crypto.createHash('sha256').update(bytes).digest('hex');
		const body = chunks => (async function* () { for (const chunk of chunks) yield chunk; })();
		const reply = (overrides = {}) => async () => ({ ok: true, status: 200, url: `${BASE}x.zip`, headers: { get: name => (name === 'content-length' ? String(bytes.length) : null) }, body: body([bytes.subarray(0, 2000), bytes.subarray(2000)]), ...overrides });
		const run = (name, overrides, args = {}) => update.download({ url: `${BASE}x.zip`, dest: path.join(tmp, name), size: bytes.length, sha256: sha, fetchImpl: reply(overrides), ...args });

		const progress = [];
		await run('ok.zip', {}, { onProgress: share => progress.push(share) });
		assert.ok(fs.readFileSync(path.join(tmp, 'ok.zip')).equals(bytes), 'the file is written whole');
		assert.deepStrictEqual([progress.at(-1), progress.length], [1, 2], 'progress ends at 100%');
		assert.strictEqual(await update.sha256OfFile(path.join(tmp, 'ok.zip')), sha);

		const refused = async (name, overrides, args, pattern) => {
			await assert.rejects(run(name, overrides, args), pattern, name);
			assert.ok(!fs.existsSync(path.join(tmp, name)), `${name}: no partial file is left`);
		};
		await refused('http.zip', {}, { url: 'http://github.com/x.zip' }, /allowed GitHub address/);
		await refused('host.zip', {}, { url: 'https://evil.example/x.zip' }, /allowed GitHub address/);
		await refused('redirect.zip', { url: 'https://evil.example/x.zip' }, {}, /redirected/);
		await refused('status.zip', { ok: false, status: 404 }, {}, /HTTP 404/);
		await refused('length.zip', { headers: { get: () => String(bytes.length + 1) } }, {}, /size of the download/);
		await refused('big.zip', { body: body([bytes, Buffer.from('extra')]), headers: { get: () => null } }, {}, /larger than announced/);
		await refused('small.zip', { body: body([bytes.subarray(0, 100)]), headers: { get: () => null } }, {}, /smaller than announced/);
		await refused('sha.zip', {}, { sha256: 'c'.repeat(64) }, /SHA-256/);
		await refused('size.zip', {}, { size: update.MAX_ZIP_BYTES + 1 }, /size is not acceptable/);
		await refused('zero.zip', {}, { size: 0 }, /size is not acceptable/);
		await assert.rejects(run('ok.zip', {}), /EEXIST/, 'an existing file is never overwritten');

		// unpacked folder checks
		const made = (name, { product = { nameShort: 'Yana Studio', yanaStudioVersion: '1.1.3' }, exe = true, link = false } = {}) => {
			const dir = path.join(tmp, name);
			fs.mkdirSync(path.join(dir, 'resources', 'app'), { recursive: true });
			if (exe) fs.writeFileSync(path.join(dir, update.EXE_NAME), 'MZ');
			if (product) fs.writeFileSync(path.join(dir, 'resources', 'app', 'product.json'), typeof product === 'string' ? product : JSON.stringify(product));
			if (link) fs.symlinkSync('/etc', path.join(dir, 'resources', 'link'));
			return dir;
		};
		assert.strictEqual(await update.checkUnpacked(made('good'), '1.1.3'), '');
		assert.match(await update.checkUnpacked(made('noexe', { exe: false }), '1.1.3'), /Yana Studio\.exe is missing/);
		assert.match(await update.checkUnpacked(made('noprod', { product: null }), '1.1.3'), /product\.json/);
		assert.match(await update.checkUnpacked(made('badjson', { product: '{nope' }), '1.1.3'), /product\.json/);
		assert.match(await update.checkUnpacked(made('other', { product: { nameShort: 'Code - OSS', yanaStudioVersion: '1.1.3' } }), '1.1.3'), /not Yana Studio/);
		assert.match(await update.checkUnpacked(made('old', { product: { nameShort: 'Yana Studio', yanaStudioVersion: '1.1.2' } }), '1.1.3'), /1\.1\.2 is not 1\.1\.3/);
		assert.match(await update.checkUnpacked(made('nover', { product: { nameShort: 'Yana Studio' } }), '1.1.3'), /unknown is not/);
		assert.match(await update.checkUnpacked(made('linked', { link: true }), '1.1.3'), /link was found/);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}

	// The VS Code side only runs on Windows, so what can be checked here is how it is built.
	const ext = path.join(__dirname, '../extensions/yana-agent/features');
	const runner = fs.readFileSync(path.join(ext, 'win-update-run.js'), 'utf8');
	const updates = fs.readFileSync(path.join(ext, 'updates.js'), 'utf8');
	assert.match(updates, /process\.platform === 'win32'[\s\S]{0,120}require\('\.\/win-update-run'\)\.offer\(release/, 'the update check hands Windows to the in-app updater');
	assert.ok(!/shell:\s*true/.test(runner), 'no shell is used to start anything');
	assert.ok(!/\bexec\(|execSync|spawnSync/.test(runner), 'only execFile and spawn with argument arrays');
	assert.match(runner, /spawn\(powershell, args, \{ detached: true, stdio: 'ignore', windowsHide: true \}\)/, 'the swap runs detached so it outlives the app');
	assert.match(runner, /update\.swapArguments\(/, 'the script arguments pass through the path checks');
	assert.match(runner, /update\.checkUnpacked\(/, 'the unpacked folder is checked before the swap');
	assert.match(runner, /update\.download\(/, 'the download goes through the checked download');
	assert.match(runner, /runningTurns > 0/, 'it waits while Yana is working');
	assert.ok((runner.match(/runningTurns > 0/g) || []).length >= 2, 'and checks again just before the restart');
	assert.match(runner, /yanaUpdatePublicKey/, 'a signing key in the product makes the signature mandatory');
	assert.match(runner, /this release has no signature/);
	assert.ok(!/rmSync\(install|rm\(install\b|rm\(`\$\{install\}`/.test(runner), 'the running install is never deleted by the extension itself');

	console.log('win-update: PASS');
})().catch(error => { console.error(error); process.exit(1); });

'use strict';
// Everything Yana ships carries one version number: Yana.app, Yana Studio, its extensions and the shared code.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(repo, file), 'utf8');
const json = file => JSON.parse(read(file));

const plist = read('yana-app/Info.plist');
const fromPlist = key => new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`).exec(plist)?.[1];
const version = fromPlist('CFBundleShortVersionString');
assert.match(version, /^\d+\.\d+\.\d+$/);

const lock = json('yana-studio/package-lock.json');
const found = {
	'yana-app/Info.plist CFBundleVersion': fromPlist('CFBundleVersion'),
	'yana-studio/package.json': json('yana-studio/package.json').version,
	'yana-studio/package-lock.json': lock.version,
	'yana-studio/package-lock.json root package': lock.packages[''].version,
	'yana-ide/extensions/yana-agent': json('yana-ide/extensions/yana-agent/package.json').version,
	'yana-ide/extensions/yana-theme': json('yana-ide/extensions/yana-theme/package.json').version,
	'Cargo.toml': /^version = "([^"]+)"/m.exec(read('Cargo.toml'))?.[1],
};
for (const [place, value] of Object.entries(found)) assert.strictEqual(value, version, `${place} must be ${version}`);
console.log(`one-version: PASS (${version})`);

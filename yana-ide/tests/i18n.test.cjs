'use strict';
// Every language dictionary must cover the same text, compile its patterns and use only the groups it captures.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const media = path.join(__dirname, '..', 'extensions', 'yana-agent', 'media');
const window = {};
const sandbox = vm.createContext({ window });
const languages = fs.readdirSync(media).filter(name => /^i18n-[a-z-]+\.js$/.test(name));
assert.ok(languages.length >= 2, 'expected at least vi and ko');
for (const file of languages) vm.runInContext(fs.readFileSync(path.join(media, file), 'utf8'), sandbox, { filename: file });

const keys = dict => Object.keys(dict.exact).sort();
const [first, ...others] = Object.keys(window.YanaStrings);
for (const code of Object.keys(window.YanaStrings)) {
	const dict = window.YanaStrings[code];
	for (const [source, text] of Object.entries(dict.exact)) {
		assert.strictEqual(source, source.trim(), `${code}: key has stray spaces: "${source}"`);
		assert.ok(text && text.trim() === text, `${code}: bad translation of "${source}"`);
	}
	for (const [regex, template] of dict.patterns) {
		const groups = new RegExp(regex + '|').exec('').length - 1;
		for (const n of template.matchAll(/\$(\d)/g)) assert.ok(Number(n[1]) >= 1 && Number(n[1]) <= groups, `${code}: ${regex} uses $${n[1]} but captures ${groups}`);
	}
}
for (const code of others) {
	assert.deepStrictEqual(keys(window.YanaStrings[code]), keys(window.YanaStrings[first]), `${code} and ${first} cover different text`);
	assert.deepStrictEqual(window.YanaStrings[code].patterns.map(p => p[0]), window.YanaStrings[first].patterns.map(p => p[0]), `${code} and ${first} have different patterns`);
}
console.log('i18n: PASS', Object.keys(window.YanaStrings).join(', '), keys(window.YanaStrings[first]).length, 'strings');

'use strict';
// media/commands.js: the built-in "/" commands.
const assert = require('node:assert');
const path = require('node:path');
const commands = require(path.join(__dirname, '../extensions/yana-agent/media/commands.js'));

assert.deepStrictEqual(commands.LIST.map(command => command.id), ['btw', 'compact', 'plan', 'learn', 'grill-me']);
assert.deepStrictEqual(commands.parse('/plan'), { name: 'plan', arg: '' });
assert.deepStrictEqual(commands.parse('  /btw what does this do?  '), { name: 'btw', arg: 'what does this do?' });
assert.deepStrictEqual(commands.parse('/grill-me my launch plan\nand pricing'), { name: 'grill-me', arg: 'my launch plan\nand pricing' }, 'the argument may span lines');
for (const text of ['', null, undefined, 'plan', '/unknown', '/plans', 'hello /plan', '/ plan', '//plan']) assert.strictEqual(commands.parse(text), null, JSON.stringify(text));
assert.match(commands.grillPrompt('my plan'), /^Grill me on my plan\./);
assert.strictEqual(commands.carryOver('  summary  '), 'Context from my earlier chat:\nsummary\n\n');
assert.match(commands.COMPACT_PROMPT, /Do not change any file/);
assert.match(commands.LEARN_PROMPT, /Do not change any file/);
console.log('commands: PASS');

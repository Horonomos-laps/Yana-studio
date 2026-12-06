'use strict';
// File viewer: what it shows, what it refuses, and the table parser behind it.
const assert = require('node:assert');
const path = require('node:path');
const root = path.join(__dirname, '../extensions/yana-agent');
const kinds = require(path.join(root, 'features/viewer-kinds.js'));
const table = require(path.join(root, 'media/table-parse.js'));

// kinds
assert.strictEqual(kinds.kindOf('/a/b/photo.PNG'), 'image');
assert.strictEqual(kinds.kindOf('clip.mp4'), 'video');
assert.strictEqual(kinds.kindOf('song.flac'), 'audio');
assert.strictEqual(kinds.kindOf('data.jsonl'), 'table');
assert.strictEqual(kinds.kindOf('face.woff2'), 'font');
for (const none of ['notes.txt', 'README', '', null, undefined, 'archive.tar.gz', 'photo.png.exe']) assert.strictEqual(kinds.kindOf(none), '', String(none));
for (const secret of ['/home/u/.env', '/p/.env.production', '/home/u/.ssh/config', 'C:\\Users\\u\\.aws\\credentials', '/k/server.pem', '/k/id_rsa', '/k/id_ed25519.pub', '/x/vault.kdbx', '/x/.npmrc', '/home/u/.kube/config']) {
	assert.strictEqual(kinds.isBlocked(secret), true, secret);
	assert.ok(kinds.refusal(secret, 1), secret);
}
for (const fine of ['/p/photo.png', '/p/env.png', '/p/keynote.csv', '/p/monkey.png']) assert.strictEqual(kinds.isBlocked(fine), false, fine);
assert.strictEqual(kinds.refusal('/p/a.csv', 100), null);
assert.match(kinds.refusal('/p/a.csv', kinds.MAX_TABLE_BYTES + 1), /MB/);
assert.strictEqual(kinds.refusal('/p/huge.mp4', 5e9), null, 'video size is not read into memory, so no cap');
assert.match(kinds.refusal('/p/a.txt', 1), /shows images/);

// parser: delimited
const csv = table.parse('name,age,note\r\n"Smith, J",42,"said ""hi""\nthere"\nLee,,\n\n', 'csv');
assert.deepStrictEqual(csv.columns, ['name', 'age', 'note']);
assert.deepStrictEqual(csv.rows, [['Smith, J', '42', 'said "hi"\nthere'], ['Lee', '', '']], 'quoted comma, doubled quote, line break, empty cells, blank last line');
assert.deepStrictEqual(table.parse('a\tb\n1\t2', 'tsv').rows, [['1', '2']]);
assert.deepStrictEqual(table.parse('\uFEFFid,v\n1,x', 'csv').columns, ['id', 'v'], 'a BOM is dropped');
assert.deepStrictEqual(table.parse('', 'csv'), { columns: [], rows: [], skipped: 0 }, 'empty file');
assert.deepStrictEqual(table.parse('h1,h2', 'csv').rows, [], 'header only');
assert.deepStrictEqual(table.parse('a,b\n"unterminated,1', 'csv').rows.length, 1, 'an unclosed quote does not hang or throw');
assert.strictEqual(table.parse('x,'.repeat(500) + 'y\n1', 'csv').columns.length, 200, 'columns are capped');

// parser: jsonl
const jl = table.parse('{"a":1,"b":"x"}\nnot json\n{"b":"y","c":{"d":1}}\n[1,2]\n7\n', 'jsonl');
assert.deepStrictEqual(jl.columns, ['a', 'b', 'c', 'value']);
assert.deepStrictEqual(jl.rows, [['1', 'x', '', ''], ['', 'y', '{"d":1}', ''], ['', '', '', '[1,2]'], ['', '', '', '7']]);
assert.strictEqual(jl.skipped, 1, 'a bad line is counted, not fatal');

// view: filter and sort
const rows = [['b', '10'], ['a', '9'], ['c', ''], ['d', '100']];
assert.deepStrictEqual(table.view(rows, { query: 'A' }), [1], 'case-insensitive filter');
assert.deepStrictEqual(table.view(rows, { column: 1 }), [1, 0, 3, 2], 'numbers sort as numbers, empty last');
assert.deepStrictEqual(table.view(rows, { column: 1, descending: true }), [3, 0, 1, 2], 'descending keeps empty last');
assert.deepStrictEqual(table.view(rows, { column: 0 }), [1, 0, 2, 3], 'text sort');
assert.deepStrictEqual(table.view(rows, { query: 'zzz' }), []);
assert.deepStrictEqual(table.view([], {}), []);
console.log('viewer: PASS');

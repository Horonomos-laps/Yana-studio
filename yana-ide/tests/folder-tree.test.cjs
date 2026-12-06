'use strict';
// media/folder-tree.js: project partitions, a folder path of up to three levels.
const assert = require('node:assert');
const path = require('node:path');
const folders = require(path.join(__dirname, '../extensions/yana-agent/media/folder-tree.js'));

assert.strictEqual(folders.normalize('Work'), 'Work');
assert.strictEqual(folders.normalize('  Work/ Clients //Acme/Extra '), 'Work / Clients / Acme', 'trims, drops empties and the 4th level');
assert.strictEqual(folders.normalize('a  b'), 'a b', 'inner spaces collapse');
assert.strictEqual(folders.normalize('x'.repeat(100)), 'x'.repeat(24), 'a segment is capped');
for (const empty of ['', '   ', '/', ' / / ', null, undefined]) assert.strictEqual(folders.normalize(empty), '', JSON.stringify(empty));
assert.ok(folders.normalize(Array.from({ length: 3 }, () => 'y'.repeat(50)).join('/')).length <= folders.MAX_NAME, 'whole name stays inside MAX_NAME');
assert.strictEqual(folders.normalize(folders.normalize('A/B/C')), 'A / B / C', 'normalising twice changes nothing');

const item = (id, folder) => ({ id, folder });
const tree = folders.buildTree([item(1, 'Work / Clients / Acme'), item(2, 'Work / Clients'), item(3, 'Work'), item(4, 'Home'), item(5, ''), item(6, undefined), item(7, 'Work/Clients/Zed'), item(8, 'Zoo')]);
assert.deepStrictEqual(tree.map(node => [node.name, node.count]), [['Home', 1], ['Work', 4], ['Zoo', 1]], 'roots A to Z; count covers the whole branch');
const work = tree[1];
assert.deepStrictEqual(work.items.map(entry => entry.id), [3], 'items sit at their own level');
assert.deepStrictEqual(work.children.map(node => [node.name, node.count, node.depth, node.path]), [['Clients', 3, 1, 'Work / Clients']]);
assert.deepStrictEqual(work.children[0].children.map(node => node.name), ['Acme', 'Zed'], 'children sorted');
assert.strictEqual(work.children[0].children[0].depth, 2);
assert.deepStrictEqual(folders.buildTree([item(1, ''), item(2)]), [], 'items without a folder are not in the tree');
assert.deepStrictEqual(folders.buildTree([]), []);
console.log('folder-tree: PASS');

'use strict';
// usage.windows(): rolling 5-hour and 7-day token totals from the local ledger.
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) { return request === 'vscode' ? 'vscode' : origResolve.call(this, request, ...rest); };
require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: { workspace: {}, EventEmitter: class { constructor() { this.event = () => {}; } fire() {} } } };
const usage = require(path.join(__dirname, '../extensions/yana-agent/features/usage.js'));

const now = Date.parse('2026-12-06T12:00:00Z');
const hoursAgo = hours => new Date(now - hours * 3600 * 1000).toISOString();
const entry = (hours, input, output) => ({ root: '', provider: 'p', model: 'm', input, output, recordedAt: hoursAgo(hours) });
const context = list => ({ globalState: { get: () => list } });

const empty = usage.windows(context([]), {}, now);
assert.deepStrictEqual([empty.h5.total, empty.d7.total, empty.h5.resetsAt], [0, 0, ''], 'empty ledger');

const mixed = usage.windows(context([entry(1, 100, 50), entry(4.9, 10, 0), entry(5.1, 1000, 0), entry(24 * 6, 5, 5), entry(24 * 8, 9999, 0)]), { h5: 300, d7: 0 }, now);
assert.strictEqual(mixed.h5.total, 160, '5-hour window counts only the last 5 hours');
assert.strictEqual(mixed.h5.rounds, 2);
assert.strictEqual(mixed.h5.limit, 300);
assert.strictEqual(mixed.d7.total, 160 + 1000 + 10, '7-day window drops the 8-day-old turn');
assert.strictEqual(mixed.d7.limit, 0, 'no limit when unset');
assert.strictEqual(mixed.h5.resetsAt, new Date(now - 4.9 * 3600 * 1000 + 5 * 3600 * 1000).toISOString(), 'resets when the oldest in-window turn ages out');

const bad = usage.windows(context([{ recordedAt: 'nonsense', input: 5, output: 5 }, entry(1, 1, 1)]), { h5: -3 }, now);
assert.strictEqual(bad.h5.total, 2, 'a record with a bad date is ignored');
assert.strictEqual(bad.h5.limit, 0, 'a negative limit means no limit');
console.log('usage-windows: PASS');

'use strict';
// usage.stats(): per-period totals, 14-day series and busiest day from the local ledger (calendar days, local time).
const assert = require('node:assert');
const Module = require('node:module');
const path = require('node:path');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) { return request === 'vscode' ? 'vscode' : origResolve.call(this, request, ...rest); };
require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: { workspace: {}, EventEmitter: class { constructor() { this.event = () => {}; } fire() {} } } };
const usage = require(path.join(__dirname, '../extensions/yana-agent/features/usage.js'));

const now = new Date(2026, 11, 6, 15, 0, 0).getTime(); // 6 Dec 2026, 15:00 local
const at = (daysBack, hour = 10) => new Date(2026, 11, 6 - daysBack, hour, 0, 0).toISOString();
const entry = (daysBack, input, output, hour) => ({ root: '', provider: 'p', model: 'm', input, output, recordedAt: at(daysBack, hour) });
const context = list => ({ globalState: { get: () => list } });

const empty = usage.stats(context([]), now);
assert.strictEqual(empty.periods.d30.total, 0, 'empty ledger');
assert.strictEqual(empty.daily.length, 14, 'always 14 days in the series');
assert.strictEqual(empty.busiest, null);

const s = usage.stats(context([entry(0, 100, 50), entry(0, 10, 0, 1), entry(6, 5, 5), entry(7, 1000, 0), entry(29, 7, 3), entry(30, 9999, 0), { recordedAt: 'nonsense', input: 5, output: 5 }, { recordedAt: new Date(now + 3600e3).toISOString(), input: 77, output: 0 }]), now);
assert.deepStrictEqual([s.periods.today.total, s.periods.today.rounds], [160, 2], 'today counts both turns, input and output');
assert.strictEqual(s.periods.today.input, 110);
assert.strictEqual(s.periods.d7.total, 170, '7 days = today and the 6 days before; day 7 is out');
assert.strictEqual(s.periods.d30.total, 170 + 1000 + 10, '30 days reaches day 29, not day 30');
assert.strictEqual(s.daily[13].date, '2026-12-06');
assert.strictEqual(s.daily[13].total, 160);
assert.strictEqual(s.daily[7].total, 10, 'day 6 back is index 7 of the series');
assert.strictEqual(s.daily[0].total, 0, 'a quiet day is 0, not missing');
assert.deepStrictEqual(s.busiest, { date: '2026-11-06', total: 9999 }, 'busiest day over the whole ledger');
console.log('usage-stats: PASS');

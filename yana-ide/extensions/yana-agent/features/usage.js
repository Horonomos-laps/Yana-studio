'use strict';
// Ghi nhận token mà provider báo về qua sự kiện `metrics` của yana-rt, mỗi lượt chat một bản ghi.
// Không phải hạn mức hay hoá đơn của nhà cung cấp. Logic gộp lấy từ app Studio cũ (host/token-usage.cjs).

const changes = require('./changes');
const { appendUsageRecords, summarizeTokenUsage } = require('../host/token-usage.cjs');

const STATE_KEY = 'yana.usage.v1';

function records(context) {
	const stored = context.globalState.get(STATE_KEY, []);
	return Array.isArray(stored) ? stored : [];
}

async function record(context, { root, provider, model, input, output }) {
	const entry = { root: root || '', provider, model: model || 'default', input, output, recordedAt: new Date().toISOString() };
	const normalized = appendUsageRecords([], [entry]);
	if (!normalized.length) return;
	const next = [...records(context), { ...normalized[0], root: entry.root }].slice(-2000);
	await context.globalState.update(STATE_KEY, next);
	changes.fire('usage');
}

// summarizeTokenUsage nhận danh sách "chat"; mỗi thư mục dự án được coi là một chat chứa usageHistory của nó.
function summary(context, root) {
	const byRoot = new Map();
	for (const entry of records(context)) {
		const list = byRoot.get(entry.root) || [];
		list.push(entry);
		byRoot.set(entry.root, list);
	}
	const chats = [...byRoot.entries()].map(([chatRoot, usageHistory]) => ({ root: chatRoot, usageHistory }));
	return summarizeTokenUsage(chats, root);
}

function count(context) {
	return records(context).length;
}

const DAY_MS = 24 * 3600 * 1000;
const CHART_DAYS = 14;
const PERIODS = [['today', 1], ['d7', 7], ['d30', 30]];

const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/**
 * Usage statistics from the local ledger: totals for today / 7 days / 30 days (calendar days, local time),
 * a per-day series for the chart, and the busiest day. A local count of what yana-rt reported, not a provider meter.
 */
function stats(context, now = Date.now()) {
	const today = startOfDay(new Date(now));
	const entries = records(context)
		.map(entry => ({ at: new Date(entry.recordedAt), input: entry.input || 0, output: entry.output || 0 }))
		.filter(entry => Number.isFinite(entry.at.getTime()) && entry.at.getTime() <= now);
	const periods = {};
	for (const [id, days] of PERIODS) {
		const from = today.getTime() - (days - 1) * DAY_MS;
		const inside = entries.filter(entry => entry.at.getTime() >= from);
		periods[id] = { input: inside.reduce((sum, entry) => sum + entry.input, 0), output: inside.reduce((sum, entry) => sum + entry.output, 0), rounds: inside.length };
		periods[id].total = periods[id].input + periods[id].output;
	}
	const perDay = new Map();
	for (const entry of entries) perDay.set(dayKey(entry.at), (perDay.get(dayKey(entry.at)) || 0) + entry.input + entry.output);
	const daily = [];
	for (let back = CHART_DAYS - 1; back >= 0; back--) {
		const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
		daily.push({ date: dayKey(date), total: perDay.get(dayKey(date)) || 0 });
	}
	const busiest = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0];
	return { periods, daily, busiest: busiest ? { date: busiest[0], total: busiest[1] } : null };
}

module.exports = { record, summary, count, stats };

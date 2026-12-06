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

const HOUR_MS = 3600 * 1000;
const WINDOWS = [['h5', 5 * HOUR_MS], ['d7', 7 * 24 * HOUR_MS]];

/**
 * Tokens used by Yana turns on this machine inside a rolling 5-hour and 7-day window, against optional limits the user sets.
 * This is a local count, not the provider's own subscription meter; `resetsAt` is when the oldest turn in the window ages out.
 */
function windows(context, limits = {}, now = Date.now()) {
	const all = records(context).map(entry => ({ at: Date.parse(entry.recordedAt), total: (entry.input || 0) + (entry.output || 0) })).filter(entry => Number.isFinite(entry.at));
	const result = {};
	for (const [id, span] of WINDOWS) {
		const inside = all.filter(entry => entry.at > now - span && entry.at <= now);
		const limit = Number(limits[id]) > 0 ? Number(limits[id]) : 0;
		const oldest = inside.length ? Math.min(...inside.map(entry => entry.at)) : 0;
		result[id] = { total: inside.reduce((sum, entry) => sum + entry.total, 0), rounds: inside.length, limit, resetsAt: oldest ? new Date(oldest + span).toISOString() : '' };
	}
	return result;
}

module.exports = { record, summary, count, windows };

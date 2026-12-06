// SPDX-License-Identifier: GPL-3.0-only
// Parses CSV / TSV / JSONL text into { columns, rows } for the file viewer. Pure, so it is tested without a browser.
(function (root, factory) {
	if (typeof module === 'object' && module.exports) module.exports = factory();
	else root.YanaTable = factory();
}(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	const MAX_ROWS = 200000;
	const MAX_COLUMNS = 200;

	/** RFC 4180 style: quoted fields may hold the delimiter, quotes ("") and line breaks. */
	function parseDelimited(text, delimiter) {
		const rows = [];
		let row = [];
		let field = '';
		let quoted = false;
		const source = String(text ?? '').replace(/^﻿/, '');
		const endField = () => { row.push(field); field = ''; };
		const endRow = () => { endField(); if (row.length > 1 || row[0] !== '') rows.push(row.slice(0, MAX_COLUMNS)); row = []; };
		for (let i = 0; i < source.length && rows.length < MAX_ROWS; i++) {
			const ch = source[i];
			if (quoted) {
				if (ch === '"' && source[i + 1] === '"') { field += '"'; i++; }
				else if (ch === '"') quoted = false;
				else field += ch;
			} else if (ch === '"' && field === '') quoted = true;
			else if (ch === delimiter) endField();
			else if (ch === '\n') endRow();
			else if (ch === '\r') { if (source[i + 1] === '\n') i++; endRow(); }
			else field += ch;
		}
		if (field !== '' || row.length) endRow();
		const [columns = [], ...body] = rows;
		return { columns, rows: body };
	}

	/** One JSON value per line; objects become rows, their keys the columns (first-seen order). */
	function parseJsonl(text) {
		const columns = [];
		const seen = new Set();
		const records = [];
		let skipped = 0;
		for (const line of String(text ?? '').split(/\r?\n/)) {
			if (!line.trim() || records.length >= MAX_ROWS) continue;
			try {
				const value = JSON.parse(line);
				const record = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : { value };
				for (const key of Object.keys(record)) if (!seen.has(key) && columns.length < MAX_COLUMNS) { seen.add(key); columns.push(key); }
				records.push(record);
			} catch (_) {
				skipped += 1;
			}
		}
		const cell = value => (value === undefined ? '' : typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value));
		return { columns, rows: records.map(record => columns.map(key => cell(record[key]))), skipped };
	}

	function parse(text, extension) {
		const ext = String(extension || '').toLowerCase().replace(/^\./, '');
		if (ext === 'jsonl' || ext === 'ndjson') return parseJsonl(text);
		return { ...parseDelimited(text, ext === 'tsv' ? '\t' : ','), skipped: 0 };
	}

	/** Compares two cells: numbers as numbers, everything else as text; empty cells last. */
	function compare(a, b) {
		const empty = value => value === '' || value === undefined;
		if (empty(a) || empty(b)) return empty(a) && empty(b) ? 0 : empty(a) ? 1 : -1;
		const na = Number(a);
		const nb = Number(b);
		if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
		return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
	}

	/** Rows that contain `query` in any cell (case-insensitive), sorted by `column` when given. Returns row indexes. */
	function view(rows, { query = '', column = -1, descending = false } = {}) {
		const needle = String(query).trim().toLowerCase();
		let indexes = rows.map((_, index) => index);
		if (needle) indexes = indexes.filter(index => rows[index].some(cell => String(cell).toLowerCase().includes(needle)));
		if (column >= 0) {
			indexes.sort((a, b) => (descending ? -1 : 1) * compare(rows[a][column], rows[b][column]) || a - b);
			if (descending) {
				// empty cells stay last in both directions
				const filled = indexes.filter(index => rows[index][column] !== '' && rows[index][column] !== undefined);
				const blank = indexes.filter(index => rows[index][column] === '' || rows[index][column] === undefined);
				indexes = filled.concat(blank);
			}
		}
		return indexes;
	}

	return { MAX_ROWS, MAX_COLUMNS, parseDelimited, parseJsonl, parse, compare, view };
}));

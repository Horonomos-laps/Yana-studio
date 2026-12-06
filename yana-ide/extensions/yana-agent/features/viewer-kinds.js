'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// What the file viewer can show, and what it must refuse. Pure, so it is tested without the editor.

const KINDS = {
	image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico'],
	video: ['mp4', 'webm', 'mov', 'm4v', 'ogv'],
	audio: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'],
	table: ['csv', 'tsv', 'jsonl', 'ndjson'],
	font: ['ttf', 'otf', 'woff', 'woff2']
};
const MAX_TABLE_BYTES = 8 * 1024 * 1024;

// Credential files and folders are never opened in the viewer, even when asked for by name.
const SECRET_FILE = /(^|[\\/])(\.env(\..*)?|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|credentials|\.npmrc|\.netrc|.*\.(pem|key|p12|pfx|kdbx|keystore|jks))$/i;
const SECRET_DIR = /(^|[\\/])\.(ssh|aws|gnupg|kube)([\\/]|$)/i;

function extensionOf(filePath) {
	const match = /\.([A-Za-z0-9]+)$/.exec(String(filePath || ''));
	return match ? match[1].toLowerCase() : '';
}

/** 'image' | 'video' | 'audio' | 'table' | 'font' | '' (not something the viewer shows). */
function kindOf(filePath) {
	const ext = extensionOf(filePath);
	return Object.keys(KINDS).find(kind => KINDS[kind].includes(ext)) || '';
}

function isBlocked(filePath) {
	const text = String(filePath || '');
	return SECRET_FILE.test(text) || SECRET_DIR.test(text);
}

/** null when the file may be shown, otherwise the reason it may not. */
function refusal(filePath, size) {
	if (isBlocked(filePath)) return 'This file can hold credentials, so the viewer will not open it.';
	const kind = kindOf(filePath);
	if (!kind) return 'The viewer shows images, video, audio, CSV/TSV/JSONL tables and fonts.';
	if (kind === 'table' && size > MAX_TABLE_BYTES) return `This table is over ${MAX_TABLE_BYTES / 1024 / 1024} MB; open it in the editor instead.`;
	return null;
}

module.exports = { KINDS, MAX_TABLE_BYTES, extensionOf, kindOf, isBlocked, refusal };

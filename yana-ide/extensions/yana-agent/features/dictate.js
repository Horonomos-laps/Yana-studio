'use strict';
// Đọc chính tả cho ô chat: mở app phụ "Yana Dictate" (yana-ide/dictate) rồi đọc từng dòng JSON nó ghi ra.
// App phụ được mở bằng `open` để macOS tính quyền micro cho chính nó, không cho IDE.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const APP = path.join(__dirname, '..', 'bin', 'Yana Dictate.app');
const LOCALES = new Set(['vi-VN', 'en-US', 'ko-KR']);
const POLL_MS = 200;
const GIVE_UP_MS = 150 * 1000; // app phụ tự dừng sau 120 giây

let run;

const available = () => process.platform === 'darwin' && fs.existsSync(APP);

function end() {
	if (!run) return;
	clearInterval(run.timer);
	fs.rmSync(run.dir, { recursive: true, force: true });
	run = undefined;
}

function finish(post, message) {
	end();
	post(message);
}

function poll(post) {
	if (!run) return;
	let lines = [];
	try {
		lines = fs.readFileSync(run.out, 'utf8').split('\n').filter(Boolean);
	} catch {
		// app phụ chưa tạo file
	}
	for (const line of lines.slice(run.seen)) {
		let event;
		try {
			event = JSON.parse(line);
		} catch {
			return; // dòng đang ghi dở: đọc lại ở nhịp sau
		}
		run.seen += 1;
		if (event.type === 'mode') run.online = event.mode === 'online';
		if (event.type === 'listening') post({ type: 'dictation', phase: 'listening', online: Boolean(run.online) });
		if (event.type === 'text') post({ type: 'dictation', phase: 'text', text: String(event.text || '') });
		if (event.type === 'error') return finish(post, { type: 'dictation', phase: 'error', reason: String(event.reason) });
		if (event.type === 'done') return finish(post, { type: 'dictation', phase: 'done' });
	}
	if (Date.now() - run.started > GIVE_UP_MS) finish(post, { type: 'dictation', phase: 'error', reason: 'timeout' });
}

function microphones() {
	return new Promise(resolve => {
		if (!available()) return resolve([]);
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yana-mics-'));
		const out = path.join(dir, 'devices.json');
		execFile('/usr/bin/open', ['-W', '-n', APP, '--args', '--list-devices', '--out', out], { timeout: 10000 }, () => {
			let list = [];
			try {
				list = JSON.parse(fs.readFileSync(out, 'utf8'));
			} catch {
				// không đọc được thì chỉ còn micro mặc định
			}
			fs.rmSync(dir, { recursive: true, force: true });
			resolve(list);
		});
	});
}

// Loa mà lệnh `say` của macOS phát ra được: mỗi dòng là "<số> <tên>".
function speakers() {
	return new Promise(resolve => {
		if (process.platform !== 'darwin') return resolve([]);
		execFile('/usr/bin/say', ['-a', '?'], (error, stdout) => {
			const rows = error ? [] : stdout.split('\n').map(line => /^\s*\d+\s+(.+)$/.exec(line)).filter(Boolean);
			resolve(rows.map(match => match[1].trim()));
		});
	});
}

const VOICES = { 'vi-VN': 'Linh', 'en-US': 'Samantha', 'ko-KR': 'Yuna' };
const MAX_SPOKEN = 8000;
let speaking;

function hush() {
	speaking?.kill();
	speaking = undefined;
}

// Đọc to bằng giọng có sẵn của macOS. Chữ đưa qua stdin, không nằm trên dòng lệnh.
async function speak(text, locale, speaker, post) {
	hush();
	if (process.platform !== 'darwin' || !text) return post({ type: 'speech', phase: 'done' });
	const args = ['-v', VOICES[locale] || VOICES['en-US'], '-f', '-'];
	if (speaker && (await speakers()).includes(speaker)) args.push('-a', speaker);
	const child = execFile('/usr/bin/say', args, error => {
		if (speaking !== child) return;
		speaking = undefined;
		post({ type: 'speech', phase: 'done', error: error ? error.message : '' });
	});
	speaking = child;
	child.stdin.end(text.slice(0, MAX_SPOKEN));
	post({ type: 'speech', phase: 'speaking' });
}

function start(locale, post, device, onDeviceOnly = false) {
	if (!available() || run) return;
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yana-dictate-'));
	run = { dir, out: path.join(dir, 'out.jsonl'), stop: path.join(dir, 'stop'), seen: 0, started: Date.now() };
	const args = ['-n', APP, '--args', '--locale', LOCALES.has(locale) ? locale : 'en-US', '--out', run.out, '--stop', run.stop];
	if (device) args.push('--device', String(device));
	if (onDeviceOnly) args.push('--on-device-only');
	execFile('/usr/bin/open', args, error => {
		if (error) finish(post, { type: 'dictation', phase: 'error', reason: error.message });
	});
	run.timer = setInterval(() => poll(post), POLL_MS);
}

// Dừng ghi; những chữ cuối vẫn về qua poll cho tới dòng "done".
function stop() {
	if (run) fs.writeFileSync(run.stop, '');
}

module.exports = { available, start, stop, microphones, speakers, speak, hush };

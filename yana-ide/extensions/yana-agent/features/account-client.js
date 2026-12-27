'use strict';
// Đăng nhập tài khoản Horonomos (OAuth 2.1, PKCE S256, quay về 127.0.0.1 theo RFC 8252).
// File này không dùng API của IDE nên kiểm thử được bằng `node --test`.

const crypto = require('node:crypto');
const http = require('node:http');

const DEFAULT_BASE = 'https://accounts.horonomos.com';
const CLIENT_ID = 'yana-studio';
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;
const REFRESH_MARGIN_MS = 60 * 1000;
const MAX_RESPONSE_BYTES = 64 * 1024;

class AccountError extends Error {
	constructor(code, message) {
		super(message || code);
		this.code = code;
	}
}

const random = () => crypto.randomBytes(32).toString('base64url');
const challengeOf = verifier => crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');

function sameText(a, b) {
	const x = Buffer.from(String(a));
	const y = Buffer.from(String(b));
	return x.length === y.length && crypto.timingSafeEqual(x, y);
}

async function call(base, path, { body, token } = {}) {
	const headers = { Accept: 'application/json' };
	if (body) headers['Content-Type'] = 'application/json';
	if (token) headers.Authorization = `Bearer ${token}`;
	let response;
	let text;
	try {
		response = await fetch(base + path, {
			method: body ? 'POST' : 'GET',
			headers,
			body: body ? JSON.stringify(body) : undefined,
			redirect: 'error',
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		text = await response.text();
	} catch (error) {
		throw new AccountError('network', error.message);
	}
	if (text.length > MAX_RESPONSE_BYTES) throw new AccountError('bad_response');
	let data;
	try { data = JSON.parse(text); } catch { throw new AccountError(response.ok ? 'bad_response' : 'server', `HTTP ${response.status}`); }
	if (!response.ok) throw new AccountError(typeof data?.error === 'string' ? data.error : 'server', `HTTP ${response.status}`);
	return data;
}

function tokensOf(data, now = Date.now()) {
	if (typeof data?.access_token !== 'string' || typeof data?.refresh_token !== 'string' || !(data.expires_in > 0)) throw new AccountError('bad_response');
	return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: now + data.expires_in * 1000 };
}

/** Mở một cổng chỉ nghe trên máy này, chờ đúng một lần quay về có `state` khớp. */
async function listen(state, page) {
	let settle;
	const result = new Promise((resolve, reject) => { settle = { resolve, reject }; });
	result.catch(() => {}); // người gọi có thể đã bỏ cuộc trước khi kịp chờ
	const server = http.createServer((req, res) => {
		const reply = (status, ok) => {
			res.writeHead(status, {
				'Content-Type': 'text/html; charset=utf-8',
				'Cache-Control': 'no-store',
				'Referrer-Policy': 'no-referrer',
				'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
				Connection: 'close',
			});
			res.end(page(ok));
		};
		let url;
		try { url = new URL(req.url, 'http://127.0.0.1'); } catch { return reply(400, false); }
		if (req.method !== 'GET' || url.pathname !== '/callback') return reply(404, false);
		// Trang khác trên máy có thể gọi cổng này: state sai thì bỏ qua và vẫn chờ tiếp.
		if (!sameText(url.searchParams.get('state') || '', state)) return reply(400, false);
		const code = url.searchParams.get('code');
		reply(code ? 200 : 400, !!code);
		if (code) settle.resolve(code);
		else settle.reject(new AccountError(url.searchParams.get('error') || 'bad_response'));
	});
	await new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', resolve);
	});
	return {
		redirectUri: `http://127.0.0.1:${server.address().port}/callback`,
		code: result,
		cancel: error => settle.reject(error),
		close: () => { server.close(); server.closeIdleConnections(); },
	};
}

/** Chạy cả lượt đăng nhập. `openBrowser(url)` trả false khi không mở được trình duyệt. */
async function signIn({ base = DEFAULT_BASE, openBrowser, signal, page = () => '', timeoutMs = SIGN_IN_TIMEOUT_MS }) {
	const verifier = random();
	const state = random();
	const waiting = await listen(state, page);
	const timer = setTimeout(() => waiting.cancel(new AccountError('timeout')), timeoutMs);
	const abort = () => waiting.cancel(new AccountError('cancelled'));
	signal?.addEventListener('abort', abort, { once: true });
	if (signal?.aborted) abort();
	try {
		const url = new URL(`${base}/oauth/authorize`);
		const params = {
			response_type: 'code',
			client_id: CLIENT_ID,
			redirect_uri: waiting.redirectUri,
			state,
			code_challenge: challengeOf(verifier),
			code_challenge_method: 'S256',
		};
		for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
		if (await openBrowser(url.toString()) === false) throw new AccountError('no_browser');
		const code = await waiting.code;
		const tokens = tokensOf(await call(base, '/oauth/token', {
			body: { grant_type: 'authorization_code', client_id: CLIENT_ID, code, code_verifier: verifier, redirect_uri: waiting.redirectUri },
		}));
		return { ...tokens, user: await profile({ base, token: tokens.accessToken }) };
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener('abort', abort);
		waiting.close();
	}
}

/** Hồ sơ hiện tại trên máy chủ: tên và email có thể vừa đổi trên trang chủ. */
async function profile({ base = DEFAULT_BASE, token }) {
	const user = await call(base, '/oauth/userinfo', { token });
	if (typeof user?.sub !== 'string' || !user.sub || typeof user.email !== 'string') throw new AccountError('bad_response');
	return { id: user.sub, email: user.email, name: typeof user.name === 'string' ? user.name : '', verified: user.email_verified === true };
}

async function refresh({ base = DEFAULT_BASE, refreshToken }) {
	return tokensOf(await call(base, '/oauth/token', { body: { grant_type: 'refresh_token', client_id: CLIENT_ID, refresh_token: refreshToken } }));
}

async function revoke({ base = DEFAULT_BASE, token }) {
	await call(base, '/oauth/revoke', { body: { token } });
}

const needsRefresh = (stored, now = Date.now()) => !(stored.expiresAt - now > REFRESH_MARGIN_MS);

module.exports = { AccountError, DEFAULT_BASE, signIn, profile, refresh, revoke, needsRefresh, challengeOf };

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const client = require('../extensions/yana-agent/features/account-client');

/** Máy chủ tài khoản giả, theo đúng quy tắc của máy chủ thật: PKCE, mã dùng một lần, refresh xoay vòng. */
async function fakeServer(t) {
	const codes = new Map();
	const state = { n: 1, revoked: [] };

	function token(body) {
		if (body.grant_type === 'authorization_code') {
			const saved = codes.get(body.code);
			codes.delete(body.code);
			if (!saved || saved.redirect !== body.redirect_uri || saved.challenge !== client.challengeOf(body.code_verifier)) return undefined;
		} else {
			if (body.refresh_token !== `r${state.n}`) return undefined;
			state.n++;
		}
		return { access_token: `a${state.n}`, token_type: 'Bearer', expires_in: 3600, refresh_token: `r${state.n}` };
	}

	const server = http.createServer((req, res) => {
		let raw = '';
		req.on('data', chunk => { raw += chunk; });
		req.on('end', () => {
			const send = (status, body) => {
				res.writeHead(status, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify(body));
			};
			if (req.url === '/oauth/userinfo') {
				if (req.headers.authorization !== `Bearer a${state.n}`) return send(401, { error: 'invalid_token' });
				return send(200, { sub: 'u1', email: 'a@example.com', name: state.name || 'A', email_verified: true });
			}
			const body = JSON.parse(raw);
			if (req.url === '/oauth/revoke') {
				state.revoked.push(body.token);
				return send(200, {});
			}
			const tokens = token(body);
			return tokens ? send(200, tokens) : send(400, { error: 'invalid_grant' });
		});
	});
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	t.after(() => { server.close(); server.closeAllConnections(); });

	function authorize(link) {
		const params = new URL(link).searchParams;
		assert.equal(params.get('client_id'), 'yana-studio');
		assert.equal(params.get('response_type'), 'code');
		assert.equal(params.get('code_challenge_method'), 'S256');
		codes.set('c1', { redirect: params.get('redirect_uri'), challenge: params.get('code_challenge') });
		return { redirect: params.get('redirect_uri'), state: params.get('state') };
	}
	return { base: `http://127.0.0.1:${server.address().port}`, authorize, state };
}

async function visit(url) {
	const response = await fetch(url);
	await response.text();
	return response.status;
}

test('signs in, refreshes once per token and revokes', async t => {
	const server = await fakeServer(t);
	const result = await client.signIn({
		base: server.base,
		openBrowser: async link => {
			const back = server.authorize(link);
			assert.equal(await visit(`${back.redirect}?code=c1&state=${back.state}`), 200);
		},
	});
	assert.deepEqual(result.user, { id: 'u1', email: 'a@example.com', name: 'A', verified: true });
	server.state.name = 'B';
	assert.equal((await client.profile({ base: server.base, token: result.accessToken })).name, 'B');
	await assert.rejects(client.profile({ base: server.base, token: 'old' }), { code: 'invalid_token' });
	assert.equal(client.needsRefresh(result), false);
	const next = await client.refresh({ base: server.base, refreshToken: result.refreshToken });
	assert.equal(next.accessToken, 'a2');
	await assert.rejects(client.refresh({ base: server.base, refreshToken: result.refreshToken }), { code: 'invalid_grant' });
	await client.revoke({ base: server.base, token: next.refreshToken });
	assert.deepEqual(server.state.revoked, ['r2']);
});

test('ignores a callback with a wrong state and still accepts the right one', async t => {
	const server = await fakeServer(t);
	const result = await client.signIn({
		base: server.base,
		openBrowser: async link => {
			const back = server.authorize(link);
			assert.equal(await visit(`${back.redirect}?code=evil&state=wrong`), 400);
			assert.equal(await visit(`${back.redirect}?code=evil`), 400);
			await visit(`${back.redirect}?code=c1&state=${back.state}`);
		},
	});
	assert.equal(result.user.id, 'u1');
});

test('reports refusal, cancel, timeout, no browser and no network', async t => {
	const { base, authorize } = await fakeServer(t);
	const refused = client.signIn({
		base,
		openBrowser: async link => {
			const back = authorize(link);
			await visit(`${back.redirect}?error=invalid_request&state=${back.state}`);
		},
	});
	await assert.rejects(refused, { code: 'invalid_request' });
	const abort = new AbortController();
	await assert.rejects(client.signIn({ base, signal: abort.signal, openBrowser: async () => { abort.abort(); } }), { code: 'cancelled' });
	await assert.rejects(client.signIn({ base, timeoutMs: 20, openBrowser: async () => true }), { code: 'timeout' });
	await assert.rejects(client.signIn({ base, openBrowser: async () => false }), { code: 'no_browser' });
	await assert.rejects(client.refresh({ base: 'http://127.0.0.1:1', refreshToken: 'x' }), { code: 'network' });
});

test('a token close to its end needs a refresh', () => {
	assert.equal(client.needsRefresh({ expiresAt: 1000 + 59000 }, 1000), true);
	assert.equal(client.needsRefresh({ expiresAt: 1000 + 61000 }, 1000), false);
	assert.equal(client.needsRefresh({}, 1000), true);
});

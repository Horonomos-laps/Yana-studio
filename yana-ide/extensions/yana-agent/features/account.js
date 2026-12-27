'use strict';
// Tài khoản Horonomos trong IDE: nhà cung cấp đăng nhập `horonomos` cho menu Tài khoản, thay cho Microsoft.
// Phải đăng nhập mới dùng được IDE (sign-in-gate.js). Token chỉ nằm trong SecretStorage.

const vscode = require('vscode');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const client = require('./account-client');
const { getActiveLanguage } = require('./language');

const PROVIDER_ID = 'horonomos';
const SECRET_KEY = 'horonomos.session';
const SITE = 'https://yana.horonomos.com';
const SITE_SECTIONS = ['info', 'signin', 'devices', 'activity', 'data']; // các mục có thật trên trang account-settings
const LOCK_STALE_MS = 45000; // dài hơn một lần gọi mạng tối đa
const LOCK_RETRY_MS = 200;

const TEXT = {
	vi: {
		waiting: 'Đang chờ đăng nhập Horonomos trong trình duyệt…',
		signedIn: 'Đã đăng nhập Horonomos: {0}',
		signedOut: 'Đã đăng xuất Horonomos.',
		network: 'Không kết nối được máy chủ tài khoản Horonomos. Kiểm tra mạng rồi thử lại.',
		timeout: 'Quá 5 phút chưa đăng nhập xong. Bấm đăng nhập để thử lại.',
		no_browser: 'Không mở được trình duyệt.',
		failed: 'Đăng nhập Horonomos không thành công ({0}).',
		expired: 'Phiên Horonomos đã hết hạn. Đăng nhập lại để tiếp tục.',
		again: 'Đăng nhập',
		pageOk: 'Đã đăng nhập',
		pageOkSub: 'Quay lại Yana Studio. Có thể đóng trang này.',
		pageBad: 'Chưa đăng nhập được',
		pageBadSub: 'Quay lại Yana Studio và thử lại.',
	},
	ko: {
		waiting: '브라우저에서 Horonomos 로그인을 기다리는 중…',
		signedIn: 'Horonomos 로그인됨: {0}',
		signedOut: 'Horonomos에서 로그아웃했습니다.',
		network: 'Horonomos 계정 서버에 연결할 수 없습니다. 네트워크를 확인한 뒤 다시 시도하세요.',
		timeout: '5분 안에 로그인이 완료되지 않았습니다. 다시 시도하세요.',
		no_browser: '브라우저를 열 수 없습니다.',
		failed: 'Horonomos 로그인에 실패했습니다({0}).',
		expired: 'Horonomos 세션이 만료되었습니다. 다시 로그인하세요.',
		again: '로그인',
		pageOk: '로그인되었습니다',
		pageOkSub: 'Yana Studio로 돌아가세요. 이 페이지는 닫아도 됩니다.',
		pageBad: '로그인하지 못했습니다',
		pageBadSub: 'Yana Studio로 돌아가 다시 시도하세요.',
	},
	en: {
		waiting: 'Waiting for you to sign in to Horonomos in the browser…',
		signedIn: 'Signed in to Horonomos: {0}',
		signedOut: 'Signed out of Horonomos.',
		network: 'Could not reach the Horonomos account server. Check your connection and try again.',
		timeout: 'Sign-in was not finished within 5 minutes. Try again.',
		no_browser: 'Could not open the browser.',
		failed: 'Horonomos sign-in failed ({0}).',
		expired: 'Your Horonomos session has expired. Sign in again to continue.',
		again: 'Sign In',
		pageOk: 'Signed in',
		pageOkSub: 'Go back to Yana Studio. You can close this page.',
		pageBad: 'Not signed in',
		pageBadSub: 'Go back to Yana Studio and try again.',
	},
};
const KNOWN_ERRORS = ['network', 'timeout', 'no_browser'];

function tr(key, value = '') {
	return (TEXT[getActiveLanguage()] || TEXT.en)[key].replace('{0}', value);
}

function page(ok) {
	const title = tr(ok ? 'pageOk' : 'pageBad');
	const sub = tr(ok ? 'pageOkSub' : 'pageBadSub');
	const css = 'body{font:16px system-ui;display:grid;place-content:center;min-height:90vh;text-align:center;color-scheme:light dark}p{opacity:.7}';
	return `<!DOCTYPE html><meta charset="utf-8"><title>Yana Studio</title><style>${css}</style><h1>${title}</h1><p>${sub}</p>`;
}

// Chỉ cấu hình cấp máy đổi được địa chỉ máy chủ: một thư mục dự án không được trỏ việc đăng nhập đi nơi khác.
function base() {
	const configured = vscode.workspace.getConfiguration('yana').inspect('account.server')?.globalValue;
	if (typeof configured !== 'string' || !configured) return client.DEFAULT_BASE;
	try {
		const url = new URL(configured);
		if (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')) return url.origin;
	} catch { /* địa chỉ hỏng thì dùng mặc định */ }
	return client.DEFAULT_BASE;
}

function toSession(stored) {
	return { id: stored.id, accessToken: stored.accessToken, account: { id: stored.user.id, label: stored.user.email }, scopes: [] };
}

class HoronomosProvider {
	constructor(context) {
		this.secrets = context.secrets;
		this.lockFile = path.join(context.globalStorageUri.fsPath, 'account.lock');
		this.emitter = new vscode.EventEmitter();
		this.onDidChangeSessions = this.emitter.event;
		this.known = undefined; // phiên mà cửa sổ này đã báo cho IDE
		this.queue = Promise.resolve();
	}

	async read() {
		const raw = await this.secrets.get(SECRET_KEY);
		if (!raw) return undefined;
		try {
			const stored = JSON.parse(raw);
			return stored?.id && stored.user?.id && stored.refreshToken ? stored : undefined;
		} catch {
			return undefined;
		}
	}

	/** So phiên đang lưu với phiên đã báo; cửa sổ khác đăng nhập hoặc đăng xuất cũng đi qua đây. */
	async sync() {
		const stored = await this.read();
		const next = stored && toSession(stored);
		const previous = this.known;
		this.known = next;
		if (previous?.id === next?.id) return;
		this.emitter.fire({ added: next ? [next] : [], removed: previous ? [previous] : [], changed: [] });
	}

	// Refresh token chỉ dùng được một lần; máy chủ huỷ cả phiên nếu thấy nó hai lần. Vì vậy các cửa sổ phải xếp hàng.
	async locked(work) {
		await fs.mkdir(path.dirname(this.lockFile), { recursive: true });
		for (;;) {
			try {
				const handle = await fs.open(this.lockFile, 'wx');
				await handle.close();
				break;
			} catch (error) {
				if (error.code !== 'EEXIST') throw error;
				const stat = await fs.stat(this.lockFile).catch(() => undefined);
				if (stat && Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
					await fs.unlink(this.lockFile).catch(() => {});
				} else {
					await new Promise(resolve => setTimeout(resolve, LOCK_RETRY_MS));
				}
			}
		}
		try {
			return await work();
		} finally {
			await fs.unlink(this.lockFile).catch(() => {});
		}
	}

	async refreshStored() {
		const latest = await this.read(); // cửa sổ khác có thể vừa làm mới xong
		if (!latest || !client.needsRefresh(latest)) return latest;
		try {
			const tokens = await client.refresh({ base: base(), refreshToken: latest.refreshToken });
			const next = { ...latest, ...tokens };
			await this.secrets.store(SECRET_KEY, JSON.stringify(next));
			return next;
		} catch (error) {
			if (error.code !== 'invalid_grant') return latest; // mất mạng: vẫn giữ phiên, lần sau thử lại
			await this.secrets.delete(SECRET_KEY);
			vscode.window.showWarningMessage(tr('expired'), tr('again')).then(pick => { if (pick) this.signInWithMessage(); });
			return undefined;
		}
	}

	/** Phiên đang lưu, token đã được làm mới nếu sắp hết hạn. */
	fresh() {
		const run = this.queue.then(async () => {
			const stored = await this.read();
			if (!stored || !client.needsRefresh(stored)) return stored;
			return this.locked(() => this.refreshStored());
		});
		this.queue = run.catch(() => {});
		return run;
	}

	/** Lấy lại tên và email từ máy chủ. Trả true nếu có thay đổi; mất mạng thì giữ bản đang lưu. */
	async updateProfile() {
		const stored = await this.fresh();
		if (!stored) return false;
		const user = await client.profile({ base: base(), token: stored.accessToken });
		if (user.id !== stored.user.id) return false;
		return this.locked(async () => {
			const latest = await this.read(); // cửa sổ khác có thể vừa đổi token hoặc đăng xuất
			if (latest?.id !== stored.id || ['name', 'email', 'verified'].every(key => latest.user[key] === user[key])) return false;
			await this.secrets.store(SECRET_KEY, JSON.stringify({ ...latest, user }));
			return true;
		});
	}

	async getSessions() {
		const stored = await this.fresh();
		return stored ? [toSession(stored)] : [];
	}

	async runSignIn(token) {
		const abort = new AbortController();
		token.onCancellationRequested(() => abort.abort());
		const previous = await this.read();
		const result = await client.signIn({
			base: base(),
			page,
			signal: abort.signal,
			openBrowser: url => vscode.env.openExternal(vscode.Uri.parse(url, true)),
		});
		const stored = { id: crypto.randomUUID(), ...result };
		await this.secrets.store(SECRET_KEY, JSON.stringify(stored));
		if (previous) client.revoke({ base: base(), token: previous.refreshToken }).catch(() => {});
		await this.sync();
		return toSession(stored);
	}

	createSession() {
		if (!this.signingIn) {
			const options = { location: vscode.ProgressLocation.Notification, title: tr('waiting'), cancellable: true };
			const run = Promise.resolve(vscode.window.withProgress(options, (_progress, token) => this.runSignIn(token)));
			this.signingIn = run.finally(() => { this.signingIn = undefined; });
		}
		return this.signingIn;
	}

	async removeSession() {
		const stored = await this.read();
		await this.secrets.delete(SECRET_KEY);
		await this.sync();
		// Mất mạng vẫn đăng xuất trên máy này.
		if (stored) await client.revoke({ base: base(), token: stored.refreshToken }).catch(() => {});
	}

	async signInWithMessage() {
		try {
			const session = await this.createSession();
			vscode.window.showInformationMessage(tr('signedIn', session.account.label));
			return true;
		} catch (error) {
			if (error.code === 'cancelled') return false;
			const message = KNOWN_ERRORS.includes(error.code) ? tr(error.code) : tr('failed', error.code || error.message);
			vscode.window.showErrorMessage(message);
			return false;
		}
	}
}

const changes = new vscode.EventEmitter();
let provider;

/** Người đang đăng nhập, không kèm token; dùng cho trang Cài đặt và màn hình mở đầu. */
async function current() {
	const stored = await provider?.read();
	return stored ? { email: stored.user.email, name: stored.user.name, verified: stored.user.verified } : null;
}

async function updateProfile() {
	try {
		if (await provider?.updateProfile()) changes.fire();
	} catch (error) {
		console.warn('[yana] cannot update the profile', error.code || error.message);
	}
}

/** Mở đúng mục của trang tài khoản trên trang chủ; việc sửa hồ sơ chỉ làm ở đó. */
function openPage(section) {
	const lang = getActiveLanguage();
	const page = `account-settings${lang === 'vi' ? '' : lang === 'ko' ? '-ko' : '-en'}.html`;
	const anchor = SITE_SECTIONS.includes(section) ? `#${section}` : '';
	return vscode.env.openExternal(vscode.Uri.parse(`${SITE}/${page}${anchor}`, true));
}

async function signOut() {
	if (!await current()) return;
	await provider.removeSession();
	vscode.window.showInformationMessage(tr('signedOut'));
}

function activate(context) {
	provider = new HoronomosProvider(context);
	context.subscriptions.push(
		vscode.authentication.registerAuthenticationProvider(PROVIDER_ID, 'Horonomos', provider, { supportsMultipleAccounts: false }),
		provider.onDidChangeSessions(() => changes.fire()),
		context.secrets.onDidChange(event => { if (event.key === SECRET_KEY) provider.sync().catch(() => {}); }),
		vscode.commands.registerCommand('yana.account.signIn', () => provider.signInWithMessage()),
		vscode.commands.registerCommand('yana.account.signOut', signOut),
	);
	provider.sync().catch(() => {});
}

module.exports = { id: 'account', activate, current, updateProfile, openPage, onDidChange: changes.event, HoronomosProvider };

'use strict';
// Cổng đăng nhập: muốn dùng Yana Studio phải có tài khoản Horonomos.
// Chỉ cần đăng nhập một lần: phiên đã lưu vẫn dùng được khi mất mạng hoặc máy chủ tài khoản không trả lời.

const vscode = require('vscode');
const account = require('./account');
const { getActiveLanguage } = require('./language');

const TEXT = {
	vi: {
		title: 'Đăng nhập để dùng Yana Studio',
		detail: 'Yana Studio cần một tài khoản Horonomos. Nếu chưa có, tạo miễn phí ngay trên trang đăng nhập. Chỉ cần đăng nhập một lần, sau đó mất mạng vẫn dùng được.',
		signIn: 'Đăng nhập hoặc tạo tài khoản',
		quit: 'Thoát',
	},
	ko: {
		title: 'Yana Studio를 사용하려면 로그인하세요',
		detail: 'Yana Studio에는 Horonomos 계정이 필요합니다. 계정이 없으면 로그인 페이지에서 무료로 만들 수 있습니다. 한 번만 로그인하면 이후에는 오프라인에서도 사용할 수 있습니다.',
		signIn: '로그인 또는 계정 만들기',
		quit: '종료',
	},
	en: {
		title: 'Sign in to use Yana Studio',
		detail: 'Yana Studio needs a Horonomos account. If you do not have one, create it for free on the sign-in page. You sign in once; after that it also works offline.',
		signIn: 'Sign In or Create Account',
		quit: 'Quit',
	},
};

let asking;

async function ask() {
	while (!await account.current()) {
		const text = TEXT[getActiveLanguage()] || TEXT.en;
		const signIn = { title: text.signIn };
		const quit = { title: text.quit, isCloseAffordance: true };
		const pick = await vscode.window.showInformationMessage(text.title, { modal: true, detail: text.detail }, signIn, quit);
		if (await account.current()) return; // đã đăng nhập ở cửa sổ khác trong lúc chờ
		if (pick !== signIn) {
			await vscode.commands.executeCommand('workbench.action.quit');
			return;
		}
		await vscode.commands.executeCommand('yana.account.signIn');
	}
}

/** Hỏi đăng nhập nếu chưa có phiên; mỗi cửa sổ chỉ mở một câu hỏi tại một thời điểm. */
function requireSignIn() {
	if (!asking) asking = ask().finally(() => { asking = undefined; });
	return asking;
}

function activate(context) {
	if (context.extensionMode === vscode.ExtensionMode.Test) return;
	const start = () => requireSignIn().catch(error => vscode.window.showErrorMessage(`Yana: ${error.message}`));
	context.subscriptions.push(account.onDidChange(start)); // đăng xuất hoặc phiên hết hạn
	start();
}

module.exports = { id: 'sign-in-gate', activate, requireSignIn };

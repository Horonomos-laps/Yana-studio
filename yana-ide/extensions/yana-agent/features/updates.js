'use strict';
// Quản lý kiểm tra và cập nhật TÁCH BIỆT giữa:
// 1. Yana Studio: Ứng dụng Desktop IDE (phiên bản đọc từ product.json "yanaStudioVersion", tag ide-v*)
// 2. Yana Runtime: Binary lõi yana-rt (phiên bản crates.io hoặc git tag rt-v*)
// Hai bản phát hành song song, hoàn toàn độc lập, không gộp chung thông báo.

const vscode = require('vscode');
const { execFile, exec } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { binary } = require('../cli');
const { getActiveLanguage } = require('./language');

// The installed build's own version, stamped into product.json by scripts/merge-product.mjs. A number
// written here by hand went stale (1.6.2 while 1.7.0 was installed) and the update prompt never stopped.
// Unknown version (a dev build without the stamp) means no Studio update prompt rather than a false one.
function studioCurrentVersion() {
	try {
		const product = JSON.parse(fs.readFileSync(path.join(vscode.env.appRoot, 'product.json'), 'utf8'));
		const version = product.yanaStudioVersion;
		return typeof version === 'string' && /^\d+\.\d+\.\d+/.test(version) ? version : null;
	} catch (error) {
		console.warn(`[yana-agent] updates: cannot read product.json version: ${error.message}`);
		return null;
	}
}
// Yana Studio alone is published in the Yana-studio repository (ide-v tags, next to the app's own app-v ones).
const STUDIO_RELEASES_API = 'https://api.github.com/repos/Horonomos-laps/Yana-studio/releases?per_page=30';
const GITHUB_RELEASES_API = 'https://api.github.com/repos/Horonomos-laps/Yana-AI/releases?per_page=15';
const CRATES_IO_YANA_RT_API = 'https://crates.io/api/v1/crates/yana-rt';

function parseSemver(v) {
	if (!v) return [0, 0, 0];
	const clean = String(v).replace(/^[^\d]*/, '').split('-')[0].split('+')[0];
	const parts = clean.split('.').map(n => parseInt(n, 10) || 0);
	while (parts.length < 3) parts.push(0);
	return parts.slice(0, 3);
}

function compareSemver(v1, v2) {
	const [maj1, min1, pat1] = parseSemver(v1);
	const [maj2, min2, pat2] = parseSemver(v2);
	if (maj1 !== maj2) return maj1 - maj2;
	if (min1 !== min2) return min1 - min2;
	return pat1 - pat2;
}

async function getRuntimeVersion() {
	const bin = binary();
	if (!bin) return null;
	return new Promise(resolve => {
		execFile(bin, ['--version'], { timeout: 4000 }, (err, stdout) => {
			if (err) return resolve(null);
			const line = String(stdout || '').trim().split('\n')[0];
			const match = line.match(/yana-rt\s+(\d+\.\d+\.\d+)/i) || line.match(/(\d+\.\d+\.\d+)/);
			resolve(match ? match[1] : null);
		});
	});
}

function getI18n(lang) {
	if (lang.startsWith('vi')) {
		return {
			checking: 'Đang kiểm tra cập nhật cho Yana Studio và Yana Runtime (yana-rt)...',
			checkFailed: 'Không kiểm tra được bản mới. Kiểm tra mạng rồi thử lại.',
			appFound: (newVer, curVer) => `Đã có Yana v${newVer} (đang chạy v${curVer}). Studio được cập nhật cùng app Yana: mở app Yana và chọn Kiểm tra bản mới.`,
			btnOpenApp: 'Mở app Yana',
			allUpToDate: (sVer, rtVer) => `Yana Studio (v${sVer}) và Yana Runtime (v${rtVer || '?'}) đều đang ở phiên bản mới nhất.`,
			studioFound: (newVer, curVer) => `Đã có bản phát hành mới cho Yana Studio: v${newVer} (bản đang chạy: v${curVer})!`,
			runtimeFound: (newVer, curVer) => `Đã có bản cập nhật lõi Yana Runtime mới: rt-v${newVer} (bản trên máy: v${curVer || 'chưa có'})!`,
			btnDownloadStudio: 'Tải bản cài đặt (DMG / Installer)',
			btnUpdateRuntime: 'Cập nhật lõi ngay',
			btnChangelog: 'Xem chi tiết',
			btnLater: 'Để sau',
			updatingRuntime: (v) => `Đang nâng cấp lõi yana-rt lên v${v}...`,
			runtimeSuccess: (v) => `Đã cập nhật lõi Yana Runtime (yana-rt) thành công lên v${v}!`,
			runtimeFailed: (v, err) => `Không thể tự động cập nhật yana-rt lên v${v}: ${err}. Vui lòng mở Terminal chạy: cargo install yana-rt --force`,
			btnOpenTerminal: 'Mở Terminal',
			noRuntimeFound: 'Chưa tìm thấy binary yana-rt trên máy. Bạn có thể cài đặt bằng lệnh: cargo install yana-rt'
		};
	}
	if (lang.startsWith('ko')) {
		return {
			checking: 'Yana Studio 및 Yana Runtime (yana-rt) 업데이트를 확인하는 중...',
			checkFailed: '새 버전을 확인하지 못했습니다. 네트워크를 확인한 뒤 다시 시도하세요.',
			appFound: (newVer, curVer) => `Yana v${newVer}이(가) 나왔습니다(현재 v${curVer}). Studio는 Yana 앱과 함께 업데이트됩니다. Yana 앱에서 업데이트 확인을 선택하세요.`,
			btnOpenApp: 'Yana 앱 열기',
			allUpToDate: (sVer, rtVer) => `Yana Studio (v${sVer}) 및 Yana Runtime (v${rtVer || '?'}) 모두 최신 버전입니다.`,
			studioFound: (newVer, curVer) => `Yana Studio 새 버전이 출시되었습니다: v${newVer} (현재: v${curVer})!`,
			runtimeFound: (newVer, curVer) => `Yana Runtime 코어 새 업데이트가 있습니다: rt-v${newVer} (설치된 버전: v${curVer || '없음'})!`,
			btnDownloadStudio: '설치 파일 다운로드 (DMG / Installer)',
			btnUpdateRuntime: '코어 지금 업데이트',
			btnChangelog: '릴리스 정보',
			btnLater: '나중에',
			updatingRuntime: (v) => `yana-rt 코어를 v${v}(으)로 업데이트 중...`,
			runtimeSuccess: (v) => `Yana Runtime (yana-rt) 코어가 v${v}(으)로 성공적으로 업데이트되었습니다!`,
			runtimeFailed: (v, err) => `yana-rt v${v} 자동 업데이트 실패: ${err}. 터미널에서 실행: cargo install yana-rt --force`,
			btnOpenTerminal: '터미널 열기',
			noRuntimeFound: '머신에서 yana-rt 바이너리를 찾을 수 없습니다. 다음 명령으로 설치할 수 있습니다: cargo install yana-rt'
		};
	}
	return {
		checking: 'Checking for updates for Yana Studio and Yana Runtime (yana-rt)...',
		checkFailed: 'Could not check for a new version. Check your connection and try again.',
		appFound: (newVer, curVer) => `Yana v${newVer} is available (running v${curVer}). Studio is updated together with the Yana app: open Yana and choose Check for updates.`,
		btnOpenApp: 'Open Yana',
		allUpToDate: (sVer, rtVer) => `Yana Studio (v${sVer}) and Yana Runtime (v${rtVer || '?'}) are both up to date.`,
		studioFound: (newVer, curVer) => `A new release of Yana Studio is available: v${newVer} (running: v${curVer})!`,
		runtimeFound: (newVer, curVer) => `A new Yana Runtime core update is available: rt-v${newVer} (installed: v${curVer || 'none'})!`,
		btnDownloadStudio: require('./edition').studioDownloadLabel(process.platform),
		btnUpdateRuntime: 'Update Core Now',
		btnChangelog: 'View Details',
		btnLater: 'Later',
		updatingRuntime: (v) => `Upgrading yana-rt core to v${v}...`,
		runtimeSuccess: (v) => `Successfully updated Yana Runtime (yana-rt) core to v${v}!`,
		runtimeFailed: (v, err) => `Could not auto-update yana-rt to v${v}: ${err}. Please run in Terminal: cargo install yana-rt --force`,
		btnOpenTerminal: 'Open Terminal',
		noRuntimeFound: 'No yana-rt binary found. You can install it via: cargo install yana-rt'
	};
}

async function fetchLatestStudioRelease(bundled = bundledInYanaApp()) {
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 6000);
		const res = await fetch(STUDIO_RELEASES_API, {
			signal: controller.signal,
			headers: { 'User-Agent': 'Yana-Studio-Desktop' }
		}).catch(() => null);
		clearTimeout(timer);
		if (!res || !res.ok) return null;
		const releases = await res.json().catch(() => []);
		if (!Array.isArray(releases)) return null;

		for (const r of releases) {
			const tag = r.tag_name || '';
			const match = tag.match(require('./edition').studioTagPattern(process.platform, bundled));
			if (match && !r.draft && !r.prerelease && require('./edition').hasPlatformAsset(process.platform, r.assets)) {
				return {
					tag,
					version: match[1],
					url: r.html_url || `https://github.com/Horonomos-laps/Yana-studio/releases/tag/${tag}`,
					body: r.body || '',
					assets: r.assets || []
				};
			}
		}
		return null;
	} catch {
		return null;
	}
}

async function fetchLatestRuntimeVersion() {
	// Ưu tiên 1: crates.io
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 6000);
		const res = await fetch(CRATES_IO_YANA_RT_API, {
			signal: controller.signal,
			headers: { 'User-Agent': 'yana-ide (https://github.com/Horonomos-laps/Yana-studio)' }
		}).catch(() => null);
		clearTimeout(timer);
		if (res && res.ok) {
			const data = await res.json().catch(() => null);
			const newest = data?.crate?.newest_version || data?.crate?.max_version;
			if (newest) {
				return {
					version: newest,
					url: `https://crates.io/crates/yana-rt/${newest}`,
					source: 'crates.io'
				};
			}
		}
	} catch {
		// Thử tiếp qua GitHub tags
	}

	// Ưu tiên 2: GitHub releases có tag rt-v*
	try {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 6000);
		const res = await fetch(GITHUB_RELEASES_API, {
			signal: controller.signal,
			headers: { 'User-Agent': 'Yana-Studio-Desktop' }
		}).catch(() => null);
		clearTimeout(timer);
		if (!res || !res.ok) return null;
		const releases = await res.json().catch(() => []);
		if (Array.isArray(releases)) {
			for (const r of releases) {
				const tag = r.tag_name || '';
				const match = tag.match(/^rt-v(\d+\.\d+\.\d+)/i);
				if (match) {
					return {
						version: match[1],
						url: r.html_url || `https://github.com/Horonomos-laps/Yana-AI/releases/tag/${tag}`,
						source: 'github'
					};
				}
			}
		}
	} catch {
		// Bỏ qua
	}
	return null;
}

// Studio shipped inside Yana.app (Contents/Applications/Yana Studio.app) is updated together with Yana by
// the Yana app's own app-v* check; a separate ide-v* prompt here would offer the wrong download.
function bundledInYanaApp() {
	return require('./edition').bundledInApp(process.platform, vscode.env.appRoot);
}

// What the last check found, for the card in Settings: { at, latest, state: 'latest' | 'newer' | 'failed' }.
let lastCheck = null;

/** Asks GitHub for the newest release of this edition and remembers the answer. */
async function lookUpStudio() {
	const release = await fetchLatestStudioRelease();
	const current = studioCurrentVersion();
	const state = !release || !current ? 'failed' : compareSemver(release.version, current) > 0 ? 'newer' : 'latest';
	lastCheck = { at: Date.now(), latest: release?.version || null, release, state };
	return { release, current, state };
}

/** Versions and the last answer; no network. */
async function status() {
	return { studio: studioCurrentVersion(), runtime: await getRuntimeVersion(), bundled: bundledInYanaApp(), last: lastCheck && { latest: lastCheck.latest, state: lastCheck.state } };
}

/** Where the new version comes from: the Yana app when Studio lives inside it, otherwise the release page. */
function getUpdate() {
	const app = require('./edition').outerApp(vscode.env.appRoot);
	if (app) return new Promise((resolve, reject) => execFile('/usr/bin/open', [app], { env: require('./mac-update').appEnvironment() }, error => (error ? reject(error) : resolve())));
	if (lastCheck?.state !== 'newer') return undefined;
	offerStudio(lastCheck.release, studioCurrentVersion(), getI18n(getActiveLanguage())).catch(error => vscode.window.showErrorMessage(`Yana: ${error.message}`));
	return undefined; // the page does not wait for the answer
}

async function checkStudioUpdate(silent, t) {
	const { release, current, state } = await lookUpStudio();
	if (state !== 'newer') return false;
	if (bundledInYanaApp()) {
		if (silent) return false; // at start the Yana app itself offers it
		const choice = await vscode.window.showInformationMessage(t.appFound(release.version, current), t.btnOpenApp, t.btnLater);
		if (choice === t.btnOpenApp) await getUpdate();
		return true;
	}
	await offerStudio(release, current, t);
	return true;
}

/** Studio installed alone: Windows and Mac replace themselves after the checks, elsewhere the release page opens. */
async function offerStudio(release, current, t) {
	if (process.platform === 'win32') {
		await require('./win-update-run').offer(release, current, getActiveLanguage());
		return;
	}
	if (process.platform === 'darwin' && require('./mac-update').installFrom(vscode.env.appRoot)) {
		await require('./mac-update-run').offer(release, current, getActiveLanguage());
		return;
	}
	const choice = await vscode.window.showInformationMessage(
		t.studioFound(release.version, current),
		t.btnDownloadStudio,
		t.btnChangelog,
		t.btnLater
	);
	if (choice === t.btnDownloadStudio || choice === t.btnChangelog) {
		vscode.env.openExternal(vscode.Uri.parse(release.url));
	}
}

async function checkRuntimeUpdate(silent, t) {
	const currentRtVersion = await getRuntimeVersion();
	const remoteRt = await fetchLatestRuntimeVersion();

	if (!remoteRt) return false;

	// Nếu chưa cài hoặc bản remote mới hơn bản trên máy
	if (!currentRtVersion || compareSemver(remoteRt.version, currentRtVersion) > 0) {
		const choice = await vscode.window.showInformationMessage(
			t.runtimeFound(remoteRt.version, currentRtVersion),
			t.btnUpdateRuntime,
			t.btnChangelog,
			t.btnLater
		);
		if (choice === t.btnUpdateRuntime) {
			await performRuntimeUpdate(remoteRt.version, t);
		} else if (choice === t.btnChangelog && remoteRt.url) {
			vscode.env.openExternal(vscode.Uri.parse(remoteRt.url));
		}
		return true;
	}
	return false;
}

async function performRuntimeUpdate(targetVersion, t) {
	// No cargo, bash or ~/.local/bin on the Windows build: show the release with yana-rt.exe and let the user take it from there.
	if (process.platform === 'win32') {
		await vscode.env.openExternal(vscode.Uri.parse('https://github.com/Horonomos-laps/Yana-AI/releases/latest'));
		return;
	}
	return vscode.window.withProgress({
		location: vscode.ProgressLocation.Notification,
		title: t.updatingRuntime(targetVersion),
		cancellable: false
	}, async (progress) => {
		progress.report({ message: 'Compiling / updating yana-rt core...' });

		const home = os.homedir();
		const localBin = path.join(home, '.local', 'bin');
		const localRt = path.join(localBin, 'yana-rt');

		// Chỉ nhận binary do cargo cài từ crates.io. File trong thư mục đang mở không bao giờ được chép
		// vào ~/.local/bin: app chat và IDE đều chạy file ở đó. cwd là thư mục nhà để cargo không đọc
		// cấu hình của một dự án.
		await new Promise((resolve) => {
			const cmd = `cargo install yana-rt --force`;
			exec(cmd, { cwd: home, env: process.env, timeout: 180000 }, (error) => {
				if (!error) {
					// Nếu cargo install thành công vào ~/.cargo/bin/yana-rt, đồng bộ sang ~/.local/bin/yana-rt
					const cargoBin = path.join(home, '.cargo', 'bin', 'yana-rt');
					if (fs.existsSync(cargoBin)) {
						try {
							if (!fs.existsSync(localBin)) fs.mkdirSync(localBin, { recursive: true });
							if (fs.existsSync(localRt)) fs.unlinkSync(localRt);
							fs.copyFileSync(cargoBin, localRt);
							fs.chmodSync(localRt, 0o755);
						} catch (err) {
							console.error('[Yana Update] Failed to copy the installed binary:', err);
						}
					}
				}
				resolve();
			});
		});

		// Kiểm tra lại phiên bản mới sau cập nhật
		const newVer = await getRuntimeVersion();
		if (newVer && compareSemver(newVer, targetVersion) >= 0) {
			vscode.window.showInformationMessage(t.runtimeSuccess(newVer));
			// Làm mới trạng thái runtime trên status bar và panel
			try {
				await vscode.commands.executeCommand('yana.runtime.refresh');
				await vscode.commands.executeCommand('yana.models.refresh');
			} catch {}
		} else {
			const choice = await vscode.window.showErrorMessage(
				t.runtimeFailed(targetVersion, newVer ? `v${newVer} vẫn cũ` : 'không tìm thấy binary'),
				t.btnOpenTerminal,
				t.btnLater
			);
			if (choice === t.btnOpenTerminal) {
				const term = vscode.window.createTerminal('Yana Core Update');
				term.show();
				term.sendText(`cargo install yana-rt --force && cp ~/.cargo/bin/yana-rt ~/.local/bin/yana-rt 2>/dev/null || true`);
			}
		}
	});
}

async function checkForUpdates(silent = false) {
	const lang = getActiveLanguage();
	const t = getI18n(lang);

	if (!silent) {
		vscode.window.setStatusBarMessage(`$(sync~spin) ${t.checking}`, 4000);
	}

	try {
		// Kiểm tra lần lượt cả hai kênh độc lập
		const studioHasUpdate = await checkStudioUpdate(silent, t);
		const runtimeHasUpdate = await checkRuntimeUpdate(silent, t);

		if (!silent && !studioHasUpdate && !runtimeHasUpdate) {
			const currentRtVersion = await getRuntimeVersion();
			if (lastCheck?.state === 'failed') vscode.window.showWarningMessage(t.checkFailed);
			else vscode.window.showInformationMessage(t.allUpToDate(studioCurrentVersion() || '?', currentRtVersion));
		}
	} catch (error) {
		console.warn(`[yana-agent] updates: check failed: ${error.message}`);
		if (!silent) vscode.window.showWarningMessage(t.checkFailed);
	}
}

function activate(context) {
	context.subscriptions.push(
		vscode.commands.registerCommand('yana.updates.check', () => checkForUpdates(false))
	);

	// Kiểm tra khi khởi động ứng dụng (nếu cấu hình bật)
	const checkOnStartup = vscode.workspace.getConfiguration('yana.updates').get('checkOnStartup', true);
	if (checkOnStartup) {
		setTimeout(() => checkForUpdates(true), 10000);
	}
}

module.exports = {
	id: 'updates',
	activate,
	checkForUpdates,
	status,
	lookUpStudio,
	getUpdate,
	studioCurrentVersion,
	parseSemver,
	compareSemver,
	getRuntimeVersion,
	fetchLatestStudioRelease,
	fetchLatestRuntimeVersion,
	checkStudioUpdate,
	checkRuntimeUpdate,
	performRuntimeUpdate
};

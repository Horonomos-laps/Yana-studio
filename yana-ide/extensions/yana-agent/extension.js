'use strict';
// Panel Yana ở thanh bên phải: chat qua yana-rt, vệt tool call, thẻ duyệt của con người.
// Chỉ hiển thị sự kiện yana-rt thật sự phát ra. Không có số liệu, tiến độ hay diff giả.

const vscode = require('vscode');
const crypto = require('node:crypto');
const path = require('node:path');
const { resolveBinary, runtimeVersion, startTurn, supportsTurnControls, supportsEffort } = require('./runtime');
const models = require('./features/models');
const dictate = require('./features/dictate');
const composerActions = require('./features/composer-actions');
const skills = require('./features/skills');
const checkpoints = require('./features/checkpoints');
const worktrees = require('./features/worktrees');
const prompts = require('./features/enhance');
const oneshot = require('./features/oneshot');
const EFFORT_MODEL = /^claude-(opus-4-[5-8]|opus-5|sonnet-5|sonnet-4-6|haiku-5|fable-5)/;
const XHIGH_MODEL = /^claude-(opus-4-[78]|opus-5|sonnet-5|haiku-5|fable-5)/;
const takesEffort = (provider, model) => provider === 'anthropic' && EFFORT_MODEL.test(model || models.info(provider)?.defaultModel || '');
const { memorySystem } = require('./features/project');
const { instructionsOf, composeSystem } = require('./features/assistant-system');
const usage = require('./features/usage');
const conversations = require('./features/conversations');
const approvalStore = require('./features/approval-store');
const auditLog = require('./features/audit-log');
const changes = require('./features/changes');
const edits = require('./features/edits');
const { EDIT_INSTRUCTIONS } = require('./features/edit-protocol');
const MAX_RAW_EVENTS_PER_TURN = 2000; // trần số sự kiện giữ trong bộ nhớ trong một lượt (lưu bền chỉ giữ 200 đầu)
const MAX_HISTORY_MESSAGES = 40; // 20 lượt hỏi đáp gần nhất gửi kèm làm ngữ cảnh
// Chỉ dùng khi yana-rt quá cũ để chặn ghi thật: lúc đó Plan chỉ là lời nhờ model.
const WORKTREE_TASKS = 'yana.worktree.tasks'; // task text waiting for the window of a new worktree

const effects = require('./features/effects');
const { getActiveLanguage } = require('./features/language');
const PLAN_HINT = '[Plan Mode - Do not edit any files or execute write commands. Only analyze and provide a step-by-step plan]';

class YanaPanel {
	constructor(context) {
		this.context = context;
		this.view = undefined;
		this.shownId = undefined; // hội thoại panel đang hiển thị
		this.active = undefined;
		this.binary = '';
		this.version = '';
	}

	config() {
		const cfg = vscode.workspace.getConfiguration('yana');
		return { provider: cfg.get('provider', 'ollama'), model: cfg.get('model', ''), baseUrl: cfg.get('baseUrl', ''), runtimePath: cfg.get('runtimePath', '') };
	}

	async refreshRuntime() {
		this.binary = resolveBinary(this.config().runtimePath);
		this.version = await runtimeVersion(this.binary);
		this.effortReady = await supportsEffort(this.binary);
		this.postState();
	}

	postState() {
		const { provider, model } = this.config();
		const folder = vscode.workspace.workspaceFolders?.[0];
		const known = models.info(provider);
		const entry = known?.modelCatalog?.find(item => item.id === (model || known.defaultModel));
		const size = /^([\d.]+)\s*([KM])$/i.exec(String(entry?.context || ''));
		this.post({
			type: 'state',
			fx: effects.options(),
			chatMode: conversations.getMode() === 'chat',
			language: getActiveLanguage(),
			suggestions: vscode.workspace.getConfiguration('yana').get('suggestions', false),
			dictation: dictate.available(),
			effort: Boolean(this.effortReady) && takesEffort(provider, model),
			effortXhigh: XHIGH_MODEL.test(model || models.info(provider)?.defaultModel || ''),
			effortNote: !takesEffort(provider, model) ? 'This model does not take an effort level. Choose a Claude model that does.'
				: !this.effortReady ? 'This yana-rt is too old for effort levels. Update the runtime.' : '',
			contextLimit: size ? Math.round(Number(size[1]) * (size[2].toUpperCase() === 'M' ? 1e6 : 1e3)) : 0,
			runtime: { found: Boolean(this.binary), version: this.version, path: this.binary },
			provider,
			model,
			workspace: folder ? folder.name : '',
			busy: Boolean(this.active),
			trusted: vscode.workspace.isTrusted,
			capabilities: {
				approvalPreview: true,
				filePatch: false,
				modes: false,
				reasoningEffort: false,
				temperature: false,
				maxTokens: false,
				toolAllowlist: false,
				mentions: true,
				assistants: true,
				voice: { input: false, output: false },
				office: { slides: true, pdf: false }
			}
		});
	}

	post(message) {
		this.view?.webview.postMessage(message);
	}

	// Vẽ lại feed khi người dùng chuyển sang hội thoại khác (không vẽ lại khi chỉ thêm lượt mới).
	showConversation(force) {
		const current = conversations.active();
		if (!force && current?.id === this.shownId) return;
		this.shownId = current?.id;
		this.post({ type: 'conversation', title: current?.title || 'New conversation', messages: current?.messages || [] });
	}

	postHistory(open = false) {
		this.post({ type: 'history', items: conversations.summaries(), open });
	}

	// Mở màn hình Lịch sử trong panel (nút đồng hồ trên thanh tiêu đề và lệnh yana.chat.history đi qua đây).
	async openHistory() {
		await vscode.commands.executeCommand('yana.panel.focus');
		this.postHistory(true);
	}

	async onHistoryMessage(message) {
		const id = String(message.id || '');
		switch (message.type) {
			case 'history.list': return this.postHistory(false);
			case 'history.open':
				// không đổi hội thoại giữa lúc một lượt đang chạy
				if (this.active && conversations.active()?.id !== id) {
					vscode.window.showInformationMessage('Wait for the current turn to finish, or stop it, before opening another conversation.');
					return undefined;
				}
				return conversations.select(id);
			case 'history.pin': return conversations.pin(id, message.pinned === true);
			case 'history.rename': return conversations.rename(id, String(message.title || ''));
			case 'history.folder': return conversations.setFolder(id, String(message.folder || ''));
			case 'history.delete': {
				const item = conversations.summaries().find(entry => entry.id === id);
				if (!item || (this.active && item.active)) return;
				const answer = await vscode.window.showWarningMessage(`Delete "${item.title}" and its ${item.turns} turns?`, { modal: true }, 'Delete');
				if (answer === 'Delete') await conversations.remove(id);
				return;
			}
			default: return undefined;
		}
	}

	// System prompt của hội thoại mới: Project Memory + hướng dẫn của trợ lý đang chọn.
	// Code mode works in the open folder. Chat mode is for everyday questions: no folder, read-only, its own history.
	get chat() {
		return conversations.getMode() === 'chat';
	}

	get chatSandbox() {
		const dir = require('node:path').join(this.context.globalStorageUri.fsPath, 'chat-sandbox');
		require('node:fs').mkdirSync(dir, { recursive: true, mode: 0o700 });
		return dir;
	}

	async setChatMode(next) {
		if (this.active) return vscode.window.showInformationMessage('Wait for the current turn to finish, or stop it, before switching mode.');
		await conversations.setMode(next);
		this.showConversation(true);
		this.postHistory(false);
		this.postState();
	}

	systemFor(root) {
		if (this.chat) {
			const chatItems = this.context.globalState.get('yana.assistants.v1', this.defaultAssistants());
			return composeSystem('', instructionsOf(chatItems, this.context.globalState.get('yana.assistants.selected', chatItems[0]?.id || ''))) || '';
		}
		const items = this.context.globalState.get('yana.assistants.v1', this.defaultAssistants());
		const selectedId = this.context.globalState.get('yana.assistants.selected', items[0]?.id || '');
		const base = composeSystem(memorySystem(root), instructionsOf(items, selectedId));
		return base ? `${base}\n\n${EDIT_INSTRUCTIONS}` : EDIT_INSTRUCTIONS;
	}

	async newConversation() {
		if (this.active) return;
		const folder = vscode.workspace.workspaceFolders?.[0];
		await conversations.create(this.systemFor(folder?.uri.fsPath));
		this.showConversation(true);
	}

	resolveWebviewView(view) {
		this.view = view;
		const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
		view.webview.options = { enableScripts: true, localResourceRoots: [media] };
		view.webview.html = this.html(view.webview, media);
		view.webview.onDidReceiveMessage(message => this.onMessage(message));
		this.refreshRuntime();
	}

	html(webview, media) {
		const nonce = crypto.randomBytes(16).toString('base64');
		const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'panel.css'));
		const markdown = webview.asWebviewUri(vscode.Uri.joinPath(media, 'markdown.js'));
		const assistantsJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'assistants.js'));
		const voiceJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'voice.js'));
		const mentionsJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'mentions.js'));
		const auditViewJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'audit-view.js'));
		const editsJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'edits.js'));
		const promptQueueJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'prompt-queue.js'));
		const historyJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'history-view.js'));
		const folderTreeJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'folder-tree.js'));
		const fxCss = webview.asWebviewUri(vscode.Uri.joinPath(media, 'fx.css'));
		const historyCss = webview.asWebviewUri(vscode.Uri.joinPath(media, 'history-view.css'));
		const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'panel.js'));
		const usageScripts = ['i18n.js', 'i18n-vi.js', 'i18n-ko.js', 'effort-slider-setup.js', 'vendor/obsidian-prism/effort-slider-effort-i18n.js', 'vendor/obsidian-prism/effort-slider-upstream-client.js', 'vendor/obsidian-prism/ripple-core.js', 'horizon.js', 'companion-props.js', 'companion.js', 'model-grid.js', 'vendor/obsidian-prism/capsule-skin.js', 'vendor/obsidian-prism/vial-core.js', 'usage-vial.js']
			.map(file => `<script nonce="${nonce}" src="${webview.asWebviewUri(vscode.Uri.joinPath(media, file))}"></script>`).join('');
		const slashJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'slash.js'));
		const commandsJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'commands.js'));
		const checkpointJs = webview.asWebviewUri(vscode.Uri.joinPath(media, 'checkpoint-card.js'));
		const emblem = webview.asWebviewUri(vscode.Uri.joinPath(media, 'yana-emblem.svg'));
		const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data: blob: https:; script-src 'nonce-${nonce}'; font-src ${webview.cspSource};`;
		return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}"><link rel="stylesheet" href="${fxCss}"><link rel="stylesheet" href="${historyCss}"></head>
<body data-emblem="${emblem}"><div id="app"></div><script nonce="${nonce}" src="${markdown}"></script><script nonce="${nonce}" src="${assistantsJs}"></script><script nonce="${nonce}" src="${voiceJs}"></script><script nonce="${nonce}" src="${mentionsJs}"></script><script nonce="${nonce}" src="${commandsJs}"></script><script nonce="${nonce}" src="${slashJs}"></script><script nonce="${nonce}" src="${auditViewJs}"></script><script nonce="${nonce}" src="${editsJs}"></script><script nonce="${nonce}" src="${checkpointJs}"></script><script nonce="${nonce}" src="${promptQueueJs}"></script><script nonce="${nonce}" src="${folderTreeJs}"></script><script nonce="${nonce}" src="${historyJs}"></script>${usageScripts}<script nonce="${nonce}" src="${js}"></script></body></html>`;
	}

	async onMessage(message) {
		switch (message?.type) {
			case 'ready': {
				this.showConversation(true);
				this.postAssistants();
				await this.offerWorktreeTask();
				return this.refreshRuntime();
			}
			case 'home': return vscode.commands.executeCommand('yana.welcome.open');
			case 'onboarding':
			case 'openOnboarding': return vscode.commands.executeCommand('yana.onboarding.open');
			case 'guide':
			case 'openGuide': return vscode.commands.executeCommand('yana.guide.open');
			case 'history': return this.postHistory(true);
			case 'history.list':
			case 'history.open':
			case 'history.pin':
			case 'history.rename':
			case 'history.folder':
			case 'history.delete': return this.onHistoryMessage(message);
			case 'mode.set': return this.setChatMode(message.mode === 'chat' ? 'chat' : 'code');
			case 'settings': return vscode.commands.executeCommand('yana.settings.open');
			case 'send': return this.send(String(message.text || ''), Array.isArray(message.images) ? message.images : [], message.mode === 'plan' ? 'plan' : 'act', Array.isArray(message.files) ? message.files : []);
			case 'decide': return this.decide(String(message.approvalId || ''), message.decision === true);
			case 'stop': return this.active?.stop();
			case 'editApply': {
				const res = await edits.apply(message.id);
				this.post({ type: 'editResult', id: message.id, ok: res.ok, error: res.error });
				return;
			}
			case 'editReject': {
				edits.reject(message.id);
				this.post({ type: 'editResult', id: message.id, ok: false, error: 'Rejected' });
				return;
			}
			case 'editPreview': {
				try {
					await edits.preview(message.id);
				} catch (err) {
					vscode.window.showErrorMessage(`Yana edit preview: ${err.message}`);
				}
				return;
			}
			case 'reset': return this.newConversation();
			case 'listModels': return this.post({ type: 'modelMenu', ...models.modelMenu() });
			case 'selectModel': {
				await models.selectFromMenu(String(message.provider), String(message.model));
				return this.postState();
			}
			case 'dictate.start': return dictate.start(String(message.locale), event => this.post(event), message.device, vscode.workspace.getConfiguration('yana').get('dictation.onDeviceOnly', false));
			case 'audio.devices': {
				const [microphones, speakers] = await Promise.all([dictate.microphones(), dictate.speakers()]);
				return this.post({ type: 'audioDevices', microphones, speakers });
			}
			case 'speak': return dictate.speak(String(message.text || ''), String(message.locale), String(message.speaker || ''), event => this.post(event));
			case 'speak.stop': {
				dictate.hush();
				return this.post({ type: 'speech', phase: 'done' });
			}
			case 'dictate.stop': return dictate.stop();
			case 'effort': {
				this.effort = ['low', 'medium', 'high', 'xhigh'].includes(message.value) ? message.value : '';
				return undefined;
			}
			case 'openUsage': return vscode.commands.executeCommand('yana.settings.open', 'usage');
			case 'pickModel': return vscode.commands.executeCommand('yana.pickModel');
			case 'setKey': return vscode.commands.executeCommand('yana.setApiKey');
			case 'manageTrust': return vscode.commands.executeCommand('workbench.trust.manage');
			case 'openFile': {
				if (message.path) {
					const folder = vscode.workspace.workspaceFolders?.[0];
					let fullPath = String(message.path).trim();
					if (!path.isAbsolute(fullPath) && folder) {
						fullPath = path.join(folder.uri.fsPath, fullPath);
					}
					const uri = vscode.Uri.file(fullPath);
					if (require('./features/viewer').canView(fullPath)) return vscode.commands.executeCommand('yana.viewer.open', uri);
					return vscode.window.showTextDocument(uri).then(undefined, () => {
						vscode.commands.executeCommand('vscode.open', uri);
					});
				}
				return;
			}
			case 'openSettings': return vscode.commands.executeCommand('yana.modelsRuntime.open');
			case 'droppedUri': return this.handleDroppedUri(String(message.uri || ''));
			case 'checkpoint.restore': return this.restoreCheckpoint(String(message.id || ''), message.redoOf ? String(message.redoOf) : undefined);
			case 'checkpoint.patch': return checkpoints.patch(this.checkpointDir, vscode.workspace.workspaceFolders?.[0]?.uri.fsPath, String(message.id || ''), String(message.path || ''))
				.then(lines => this.post({ type: 'checkpoint.patch', id: message.id, path: message.path, lines }))
				.catch(error => this.post({ type: 'checkpoint.patch', id: message.id, path: message.path, lines: [], error: error.message }));
			case 'checkpoint.diff': return this.diffCheckpoint(String(message.id || ''), String(message.path || ''));
			case 'worktree.new': return this.newWorktreeAgent();
			case 'side.ask': return this.askSide(String(message.id || ''), String(message.quote || ''), String(message.question || ''));
			case 'thinking.diagnose': return this.diagnoseTranslation();
			case 'thinking.translate': return this.translateThinking(String(message.id || ''), String(message.text || ''));
			case 'suggest': return this.suggest(String(message.id || ''), String(message.request || ''), String(message.reply || ''));
			case 'enhance': return this.enhancePrompt(String(message.text || ''));
			case 'skills.list': return this.post({
				type: 'skills',
				items: skills.list(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath).map(({ id, description }) => ({ id, description }))
			});
			case 'addProjectFiles':
			case 'screenshot':
			case 'openFolder':
			case 'openTerminal':
			case 'openBrowser': return composerActions.handle(message.type, uri => this.handleDroppedUri(uri));
			case 'exportPresentation':
			case 'exportPresentationHtml': return this.exportPresentation(message.deck);
			case 'openOffice': return vscode.commands.executeCommand('yana.office.open');
			case 'newCanvas': return vscode.commands.executeCommand('yana.canvas.new');
			case 'openTasks': return vscode.commands.executeCommand('yana.tasks.open');
			case 'openMemory': return vscode.commands.executeCommand('yana.memory.open');
			case 'openPermissions': return vscode.commands.executeCommand('yana.permissions.open');
			case 'assistants.list': return this.postAssistants();
			case 'assistants.save': return this.saveAssistant(message.assistant);
			case 'assistants.delete': return this.deleteAssistant(message.id);
			case 'assistants.select': return this.selectAssistant(message.id);
			case 'mention.query': return this.queryMentions(String(message.text || ''));
			case 'voice.start':
			case 'voice.stop':
			case 'voice.speak': {
				this.post({ type: 'voice.state', phase: 'idle', cloud: false, error: 'Voice runtime not configured (see Settings)' });
				return;
			}
			case 'audit.load': this.post(auditLog.loadForView()); return;
			case 'office.export': return message.kind === 'audit' ? auditLog.exportLog() : undefined;
			// Công cụ chẩn đoán chạy trong terminal riêng, chỉ các tên cố định này.
			case 'runTool': return /^(doctor|scan|hunt|score|map|ci|cost)$/.test(String(message.tool)) ? vscode.commands.executeCommand(`yana.tool.${message.tool}`) : undefined;
			case 'buildScreen': {
				const taskText = `Implement the UI design from screen "${message.name || 'Canvas Screen'}" as clean, modular code for this project.\n\nHTML Preview:\n\`\`\`html\n${message.html}\n\`\`\``;
				return this.send(taskText, []);
			}
			case 'voiceInput': {
				vscode.window.showInformationMessage('Yana Voice: Speech input (whisper.cpp / cloud) is configured in Settings (F1-F4).', 'Open Settings')
					.then(choice => { if (choice === 'Open Settings') vscode.commands.executeCommand('yana.settings.open'); });
				return;
			}
			default: return undefined;
		}
	}

	defaultAssistants() {
		return [
			{
				id: 'ast_careful',
				name: 'Careful Reviewer',
				description: 'Plans carefully, explains logic before changes',
				provider: 'anthropic',
				model: 'claude-sonnet-5-5',
				mode: 'act',
				instructions: 'Be thorough, verify evidence before making claims, and prioritize safety.',
				tools: { write: true, run: true }
			},
			{
				id: 'ast_fast',
				name: 'Fast Coder',
				description: 'Quick iterations, minimal explanations',
				provider: 'openai',
				model: 'gpt-6-astra',
				mode: 'act',
				instructions: 'Provide concise, production-ready code with minimal overhead.',
				tools: { write: true, run: true }
			}
		];
	}

	async postAssistants() {
		const items = this.context.globalState.get('yana.assistants.v1', this.defaultAssistants());
		const selectedId = this.context.globalState.get('yana.assistants.selected', items[0]?.id || '');
		this.post({ type: 'assistants', items, selectedId });
	}

	async saveAssistant(assistant) {
		if (!assistant || !assistant.name) return;
		let items = this.context.globalState.get('yana.assistants.v1', this.defaultAssistants());
		const idx = items.findIndex(a => a.id === assistant.id);
		if (idx >= 0) {
			items[idx] = assistant;
		} else {
			if (items.length >= 30) items = items.slice(0, 29);
			items.push(assistant);
		}
		await this.context.globalState.update('yana.assistants.v1', items);
		this.post({ type: 'assistants.result', ok: true, id: assistant.id });
		this.postAssistants();
	}

	async deleteAssistant(id) {
		let items = this.context.globalState.get('yana.assistants.v1', this.defaultAssistants());
		items = items.filter(a => a.id !== id);
		await this.context.globalState.update('yana.assistants.v1', items);
		let selectedId = this.context.globalState.get('yana.assistants.selected', '');
		if (selectedId === id) {
			selectedId = items[0]?.id || '';
			await this.context.globalState.update('yana.assistants.selected', selectedId);
		}
		this.post({ type: 'assistants.result', ok: true });
		this.postAssistants();
	}

	async selectAssistant(id) {
		await this.context.globalState.update('yana.assistants.selected', id);
		const items = this.context.globalState.get('yana.assistants.v1', this.defaultAssistants());
		const ast = items.find(a => a.id === id);
		if (ast && ast.provider) {
			const cfg = vscode.workspace.getConfiguration('yana');
			if (ast.provider) await cfg.update('provider', ast.provider, vscode.ConfigurationTarget.Global);
			if (ast.model) await cfg.update('model', ast.model, vscode.ConfigurationTarget.Global);
		}
		this.postAssistants();
		this.refreshRuntime();
	}

	async queryMentions(query) {
		try {
			const pattern = query ? `**/*${query}*` : '**/*';
			const uris = await vscode.workspace.findFiles(pattern, '**/node_modules/**', 20);
			const folder = vscode.workspace.workspaceFolders?.[0];
			const rootPath = folder ? folder.uri.fsPath : '';
			const items = uris.map(u => {
				const relPath = rootPath && u.fsPath.startsWith(rootPath)
					? u.fsPath.slice(rootPath.length).replace(/^[/\\]/, '')
					: u.fsPath;
				return {
					kind: 'file',
					label: u.path.split('/').pop() || relPath,
					path: relPath
				};
			});
			this.post({ type: 'mentions', query, items });
		} catch {
			this.post({ type: 'mentions', query, items: [] });
		}
	}

	async apiKey(provider) {
		return models.keyFor(provider);
	}

	async handleDroppedUri(rawUri) {
		try {
			let uri;
			if (rawUri.startsWith('file://') || rawUri.startsWith('vscode-')) {
				uri = vscode.Uri.parse(rawUri);
			} else if (rawUri.startsWith('/')) {
				uri = vscode.Uri.file(rawUri);
			}
			if (!uri) return;
			const name = uri.path.split('/').pop() || 'file';
			const ext = name.split('.').pop()?.toLowerCase();
			const imageExts = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
			if (ext && imageExts.includes(ext)) {
				const bytes = await vscode.workspace.fs.readFile(uri);
				const base64 = Buffer.from(bytes).toString('base64');
				const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
				this.view?.webview.postMessage({
					type: 'attachImage',
					image: {
						mimeType,
						data: base64,
						name,
						url: `data:${mimeType};base64,${base64}`
					}
				});
			} else {
				let size = 0;
				let textContent = undefined;
				let base64 = undefined;
				try {
					const stat = await vscode.workspace.fs.stat(uri);
					size = stat.size;
					if (size <= 25 * 1024 * 1024) {
						const bytes = await vscode.workspace.fs.readFile(uri);
						const isText = ['txt', 'md', 'markdown', 'json', 'yaml', 'yml', 'js', 'ts', 'jsx', 'tsx', 'py', 'rs', 'go', 'html', 'css', 'scss', 'csv', 'sql', 'sh', 'xml'].includes(ext || '');
						if (isText && size <= 500 * 1024) {
							textContent = Buffer.from(bytes).toString('utf8');
						} else {
							base64 = Buffer.from(bytes).toString('base64');
						}
					}
				} catch {}
				this.view?.webview.postMessage({
					type: 'attachFile',
					file: {
						name,
						size,
						path: uri.fsPath,
						textContent,
						data: base64
					}
				});
			}
		} catch (err) {
			console.error('Failed to handle dropped uri:', err);
		}
	}

	async exportPresentation(deck) {
		if (!deck || !Array.isArray(deck.slides)) return;
		const folder = vscode.workspace.workspaceFolders?.[0];
		const sanitizedTitle = (deck.title || 'presentation').replace(/[^a-zA-Z0-9_\u00C0-\u024F\u1EA0-\u1EF9 -]/g, '').trim() || 'presentation';
		const defaultUri = folder
			? vscode.Uri.joinPath(folder.uri, `${sanitizedTitle}.deck.html`)
			: undefined;

		const targetUri = await vscode.window.showSaveDialog({
			defaultUri,
			filters: { 'Presentation & Slide Deck': ['html', 'pptx'] },
			saveLabel: 'Save Presentation'
		});
		if (!targetUri) return;

		const html = this.generateStandaloneDeckHtml(deck);
		await vscode.workspace.fs.writeFile(targetUri, Buffer.from(html, 'utf8'));

		const jsonUri = targetUri.with({ path: targetUri.path.replace(/\.[^.]+$/, '.presentation.json') });
		await vscode.workspace.fs.writeFile(jsonUri, Buffer.from(JSON.stringify(deck, null, 2), 'utf8'));

		const action = await vscode.window.showInformationMessage(
			`Presentation exported: ${targetUri.fsPath}. Ready for fullscreen presentation or printing to PDF.`,
			'Open in Browser', 'Show in Finder'
		);
		if (action === 'Open in Browser') {
			vscode.env.openExternal(targetUri);
		} else if (action === 'Show in Finder') {
			vscode.commands.executeCommand('revealFileInOS', targetUri);
		}
	}

	generateStandaloneDeckHtml(deck) {
		const title = deck.title || 'Presentation';
		const slides = Array.isArray(deck.slides) ? deck.slides : [];
		const slidesJson = JSON.stringify(slides);
		return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #080c14; color: #f8fafc; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
  .deck-container { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; }
  .slide-frame { width: 100%; max-width: 1200px; aspect-ratio: 16 / 9; background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; box-shadow: 0 25px 60px rgba(0,0,0,0.6); padding: 50px 60px; display: flex; flex-direction: column; justify-content: center; position: relative; }
  .slide-title { font-size: 36px; font-weight: 800; color: #38bdf8; margin-bottom: 12px; line-height: 1.25; }
  .slide-subtitle { font-size: 20px; color: #94a3b8; margin-bottom: 24px; }
  .slide-bullets { font-size: 20px; line-height: 1.8; margin-left: 30px; color: #e2e8f0; }
  .slide-code { background: #020617; border: 1px solid #1e293b; padding: 16px 20px; border-radius: 8px; font-family: monospace; font-size: 16px; color: #38bdf8; margin-top: 16px; overflow-x: auto; }
  .deck-bar { height: 60px; background: #0b0f19; border-top: 1px solid #1e293b; display: flex; align-items: center; justify-content: space-between; padding: 0 30px; font-size: 14px; }
  .btn { background: #1e293b; color: #f8fafc; border: 0; padding: 8px 16px; border-radius: 6px; cursor: pointer; font-size: 13px; font-weight: 600; }
  .btn:hover { background: #334155; }
  .btn.primary { background: #2563eb; color: #fff; }
  .btn.primary:hover { background: #1d4ed8; }
  .notes-box { display: none; position: absolute; bottom: 80px; left: 50%; transform: translateX(-50%); width: 80%; max-width: 900px; background: rgba(15, 23, 42, 0.95); border: 1px solid #334155; border-radius: 8px; padding: 16px 20px; font-size: 14px; color: #cbd5e1; font-style: italic; backdrop-filter: blur(8px); }
  @media print {
    body { background: #fff; color: #000; overflow: visible; height: auto; }
    .deck-bar, .notes-box { display: none !important; }
    .deck-container { padding: 0; display: block; }
    .slide-frame { page-break-after: always; width: 100vw; height: 56.25vw; aspect-ratio: 16 / 9; box-shadow: none; border: 0; background: #fff; color: #000; padding: 40px; }
    .slide-title { color: #0284c7; }
    .slide-bullets { color: #334155; }
  }
</style>
</head>
<body>
<div class="deck-container">
  <div class="slide-frame" id="slideFrame"></div>
  <div class="notes-box" id="notesBox"></div>
</div>
<div class="deck-bar">
  <div><strong>${title}</strong></div>
  <div style="display:flex; gap:12px; align-items:center;">
    <button class="btn" id="prevBtn">◀ Prev</button>
    <span id="counter" style="font-family:monospace; font-weight:600; min-width:60px; text-align:center;">1 / 1</span>
    <button class="btn" id="nextBtn">Next ▶</button>
    <button class="btn" id="notesBtn">📝 Notes</button>
    <button class="btn primary" id="fsBtn">Full Screen (F)</button>
  </div>
</div>
<script>
  const slides = ${slidesJson};
  let current = 0;
  let showNotes = false;
  const frame = document.getElementById('slideFrame');
  const counter = document.getElementById('counter');
  const notesBox = document.getElementById('notesBox');
  function render() {
    if (!slides.length) return;
    const s = slides[current];
    counter.textContent = (current + 1) + ' / ' + slides.length;
    document.getElementById('prevBtn').disabled = current === 0;
    document.getElementById('nextBtn').disabled = current === slides.length - 1;
    let html = '<div class="slide-title">' + (s.title || '') + '</div>';
    if (s.subtitle) html += '<div class="slide-subtitle">' + s.subtitle + '</div>';
    if (s.bullets && s.bullets.length) {
      html += '<ul class="slide-bullets">' + s.bullets.map(b => '<li>' + b + '</li>').join('') + '</ul>';
    }
    if (s.code) html += '<pre class="slide-code"><code>' + s.code + '</code></pre>';
    frame.innerHTML = html;
    notesBox.textContent = s.notes ? 'Speaker Notes: ' + s.notes : 'No speaker notes.';
  }
  document.getElementById('prevBtn').onclick = () => { if (current > 0) { current--; render(); } };
  document.getElementById('nextBtn').onclick = () => { if (current < slides.length - 1) { current++; render(); } };
  document.getElementById('notesBtn').onclick = () => { showNotes = !showNotes; notesBox.style.display = showNotes ? 'block' : 'none'; };
  document.getElementById('fsBtn').onclick = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  };
  window.onkeydown = e => {
    if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { if (current < slides.length - 1) { current++; render(); } }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { if (current > 0) { current--; render(); } }
    else if (e.key === 'n' || e.key === 'N') { showNotes = !showNotes; notesBox.style.display = showNotes ? 'block' : 'none'; }
    else if (e.key === 'f' || e.key === 'F') { document.getElementById('fsBtn').click(); }
  };
  render();
</script>
</body>
</html>`;
	}

	async preflight() {
		const folder = vscode.workspace.workspaceFolders?.[0];
		if (!this.binary) {
			return { error: 'yana-rt not found. Set its path in the yana.runtimePath setting.' };
		}
		if (!folder && !this.chat) {
			return { error: 'Open a folder before giving Yana a task.' };
		}
		if (!this.chat && !vscode.workspace.isTrusted) {
			return { error: 'This folder is in Restricted Mode. Trust it (Manage in the warning bar) before giving yana-rt a task, because yana-rt can run commands in this folder.' };
		}
		const { provider, model, baseUrl } = this.config();
		if (!models.info(provider)) {
			return { error: `Provider "${provider}" is not in the yana-rt catalog. Pick another one in Models & Runtime.` };
		}
		if (provider === 'custom' && !baseUrl) {
			return { error: 'The custom provider needs yana.baseUrl. Set it in Models & Runtime.' };
		}
		const key = await this.apiKey(provider);
		if (models.needsKey(provider) && !(await models.hasKey(provider))) {
			await models.refreshKeys(); // app chat có thể vừa lưu key
		}
		if (models.needsKey(provider) && !(await models.hasKey(provider))) {
			return { error: `No API key for ${provider}. Run "Yana: Set Provider API Key".` };
		}
		return { cwd: this.chat ? this.chatSandbox : folder.uri.fsPath, provider, model, baseUrl, key };
	}

	// Chế độ Plan, giới hạn độ dài và nhiệt độ. Chỉ gửi khi yana-rt hiểu; bản cũ sẽ từ chối trường lạ và làm hỏng cả lượt chat.
	async applyTurnControls(payload, mode) {
		const cfg = vscode.workspace.getConfiguration('yana');
		const maxTokens = cfg.get('chat.maxTokens', null);
		const temperature = cfg.get('chat.temperature', null);
		const wanted = mode === 'plan' || Number.isInteger(maxTokens) || typeof temperature === 'number';
		if (!wanted) return;
		if (!(await supportsTurnControls(this.binary))) {
			if (mode === 'plan') payload.task = `${PLAN_HINT}\n${payload.task}`;
			if (!this.warnedOldRuntime) {
				this.warnedOldRuntime = true;
				vscode.window.showWarningMessage('Yana: this yana-rt is too old to enforce Plan mode or apply reply length and temperature. Plan mode is only a request to the model until you install a newer yana-rt.');
			}
			return;
		}
		if (mode === 'plan') payload.mode = 'plan';
		if (Number.isInteger(maxTokens) && maxTokens > 0) payload.max_tokens = maxTokens;
		if (typeof temperature === 'number') payload.temperature = temperature;
	}

	// Một lần gửi hoặc duyệt tại một thời điểm: bước chuẩn bị có thể phải chờ yana-rt trả lời.
	async once(work) {
		if (this.preparing) return undefined;
		this.preparing = true;
		try {
			return await work();
		} finally {
			this.preparing = false;
		}
	}

	send(text, images = [], mode = 'act', files = []) {
		return this.once(() => this.sendNow(text, images, mode, files));
	}

	decide(approvalId, decision) {
		return this.once(() => this.decideNow(approvalId, decision));
	}

	async sendNow(text, images, mode, files) {
		let task = text.trim();
		if ((!task && images.length === 0 && files.length === 0) || this.active) {
			return;
		}
		const ready = await this.preflight();
		if (ready.error) {
			this.post({ type: 'event', event: { type: 'error', message: ready.error } });
			return;
		}
		const conversation = await conversations.ensureActive(() => this.systemFor(ready.cwd));
		this.shownId = conversation.id;
		this.post({ type: 'intent', text: task, at: new Date().toISOString(), images, files });

		if (files.length > 0) {
			const folder = vscode.workspace.workspaceFolders?.[0];
			let filesContext = '\n\n[Attached Files]:';
			for (const f of files) {
				let filePath = f.path;
				if (!filePath && f.data && folder) {
					try {
						const attachDir = vscode.Uri.joinPath(folder.uri, '.yana-ai', 'attachments');
						await vscode.workspace.fs.createDirectory(attachDir);
						const targetUri = vscode.Uri.joinPath(attachDir, f.name);
						const buf = Buffer.from(f.data, 'base64');
						await vscode.workspace.fs.writeFile(targetUri, buf);
						filePath = targetUri.fsPath;
					} catch (saveErr) {
						console.warn('Could not save external attachment to workspace:', saveErr);
					}
				}
				filesContext += `\n- **${f.name}** (${f.category || 'Document'}): ${filePath || f.name}`;
				if (f.textContent && f.textContent.length < 5000) {
					filesContext += `\n\`\`\`\n${f.textContent}\n\`\`\``;
				}
			}
			task = (task || 'Please review and process the attached file(s).') + filesContext;
		}

		const payload = { task: task || 'Analyze the attached image(s)', history: conversations.contextMessages(conversation).slice(-MAX_HISTORY_MESSAGES), session_id: conversation.id };
		const { provider: turnProvider, model: turnModel } = this.config();
		if (this.effortReady && this.effort && takesEffort(turnProvider, turnModel)) payload.effort = this.effort;
		if (ready.key) {
			payload.api_key = ready.key;
		}
		if (images.length > 0) {
			payload.images = images;
		}
		// Project Memory đi qua trường system của yana-rt. Nó được chụp lúc tạo hội thoại và giữ nguyên
		// suốt hội thoại, để system prompt không đổi giữa chừng.
		if (conversation.system) {
			payload.system = conversation.system;
		}
		const skill = skills.instructionsFor(text.trim(), ready.cwd);
		if (skill) payload.system = [payload.system, skill].filter(Boolean).join('\n\n');
		if (ready.provider === 'custom') {
			payload.base_url = ready.baseUrl;
			payload.custom_keyless = !ready.key;
		}
		await this.applyTurnControls(payload, this.chat ? 'plan' : mode);
		const summaryLabel = text.trim() || (files.length > 0 ? `[${files.length} Attached File(s)]` : images.length === 1 ? '[Attached Image]' : `[${images.length} Images]`);
		const checkpoint = await this.takeCheckpoint(ready.cwd, summaryLabel);
		this.run({ ...ready, resume: false, payload, conversationId: conversation.id, checkpoint }, summaryLabel);
	}

	async decideNow(approvalId, decision) {
		if (!approvalId || this.active) {
			return;
		}
		const ready = await this.preflight();
		if (ready.error) {
			this.post({ type: 'event', event: { type: 'error', message: ready.error } });
			return;
		}
		// Tiếp tục đúng lượt đang chờ duyệt, để phần trả lời sau khi duyệt được lưu chung với câu hỏi gốc.
		const pending = this.pendingTurn || {};
		// yana-rt chỉ tiếp tục bằng đúng nhà cung cấp đã tạm dừng, kể cả khi người dùng vừa đổi lựa chọn.
		const provider = pending.provider || ready.provider;
		const key = provider === ready.provider ? ready.key : await models.keyFor(provider);
		const payload = { approval_id: approvalId, decision, decided_by: 'human:yana-studio' };
		if (key) {
			payload.api_key = key;
		}
		this.pendingTurn = undefined;
		this.run({ ...ready, provider, model: pending.model || ready.model, key, resume: true, retry: pending, payload, conversationId: pending.conversationId, checkpoint: pending.checkpoint, priorReply: pending.reply, priorEvents: pending.events }, pending.task || '');
	}

	async newWorktreeAgent() {
		const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		if (!cwd || !vscode.workspace.isTrusted) return vscode.window.showErrorMessage('Yana: open and trust a project folder first.');
		const task = (await vscode.window.showInputBox({ title: 'New agent in its own worktree', prompt: 'What should this agent do? A new branch and folder are made beside this project.', ignoreFocusOut: true }))?.trim();
		if (!task) return;
		try {
			const made = await worktrees.create(cwd, task);
			await this.context.globalState.update(WORKTREE_TASKS, { ...this.context.globalState.get(WORKTREE_TASKS, {}), [made.folder]: task });
			if (made.dirty) vscode.window.showWarningMessage(`Yana: uncommitted changes stay here. The new worktree (${made.branch}) starts from the last commit.`);
			await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(made.folder), { forceNewWindow: true });
		} catch (error) {
			vscode.window.showErrorMessage(`Yana: could not create the worktree. ${error.message}`);
		}
	}

	// In the new window: put the task in the composer once. It is not sent; the person presses Send.
	async offerWorktreeTask() {
		const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const { [cwd]: task, ...rest } = this.context.globalState.get(WORKTREE_TASKS, {});
		if (!task) return;
		await this.context.globalState.update(WORKTREE_TASKS, rest);
		this.post({ type: 'prefill', text: task });
	}

	// Rewrites the draft in the composer. Runs away from the project, in Plan Mode.
	// Options for a read-only model turn away from the project: ready checks, new enough runtime, empty folder.
	async sideOptions() {
		const ready = await this.preflight();
		if (ready.error) throw new Error(ready.error);
		if (!(await supportsTurnControls(this.binary))) throw new Error('This yana-rt is too old to run it read-only. Install a newer one.');
		const empty = require('node:path').join(this.context.globalStorageUri.fsPath, 'enhance-sandbox');
		require('node:fs').mkdirSync(empty, { recursive: true, mode: 0o700 });
		return { binary: this.binary, ...ready, cwd: empty };
	}

	async enhancePrompt(text) {
		try {
			const result = await prompts.enhance(startTurn, await this.sideOptions(), text);
			this.post({ type: 'enhanced', original: text, text: result });
		} catch (error) {
			this.post({ type: 'enhanced', original: text, error: error.message });
		}
	}

	// A question about selected text, answered on the side: nothing is added to the conversation.
	async askSide(id, quote, question) {
		try {
			this.post({ type: 'side.answer', id, text: await oneshot.askAside(startTurn, await this.sideOptions(), quote, question) });
		} catch (error) {
			this.post({ type: 'side.answer', id, error: error.message });
		}
	}

	// One-click check behind the thinking translation: reports each step without ever showing a key.
	async diagnoseTranslation() {
		const steps = await require('./features/diagnose').run({
			prepare: () => this.sideOptions(),
			roundTrip: options => oneshot.translate(startTurn, options, 'Hello', getActiveLanguage())
		});
		this.post({ type: 'thinking.diagnosed', steps });
	}

	// Translates a model's thinking text into the panel language, away from the project and the conversation.
	async translateThinking(id, text) {
		try {
			this.post({ type: 'thinking.translated', id, text: await oneshot.translate(startTurn, await this.sideOptions(), text, getActiveLanguage()) });
		} catch (error) {
			this.post({ type: 'thinking.translated', id, error: error.message });
		}
	}

	// Follow-up ideas after a reply. Off by default because it costs one more model call per reply.
	async suggest(id, request, reply) {
		if (!vscode.workspace.getConfiguration('yana').get('suggestions', false)) return;
		try {
			this.post({ type: 'suggestions', id, items: await oneshot.suggestNext(startTurn, await this.sideOptions(), request, reply) });
		} catch (error) {
			console.warn('Yana suggestions skipped:', error.message);
		}
	}

	get checkpointDir() { return this.context.globalStorageUri.fsPath; }

	// A failed checkpoint never stops the turn; the turn just has no Undo.
	async takeCheckpoint(cwd, label) {
		if (this.chat || !vscode.workspace.getConfiguration('yana').get('checkpoints', true)) return undefined;
		return checkpoints.snapshot(this.checkpointDir, cwd, `before: ${label}`).catch(error => {
			console.warn('Yana checkpoint skipped:', error.message);
			return undefined;
		});
	}

	reportChanges(cwd, id) {
		checkpoints.changes(this.checkpointDir, cwd, id)
			.then(files => { if (files.length) this.post({ type: 'checkpoint', id, files }); })
			.catch(error => console.warn('Yana checkpoint changes:', error.message));
	}

	async restoreCheckpoint(id, redoOf) {
		const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const reply = redoOf ? { type: 'checkpoint.redone', redoOf } : { type: 'checkpoint.restored', id };
		if (this.active) return this.post({ ...reply, error: 'Wait for the current turn to finish first.' });
		const files = await checkpoints.changes(this.checkpointDir, cwd, id).catch(() => []);
		if (!files.length) return this.post({ ...reply, error: 'Nothing to change: the files already match.' });
		const verb = redoOf ? 'Bring back' : 'Undo';
		const ok = await vscode.window.showWarningMessage(`${verb} changes in ${files.length} file(s)? Unsaved edits in open editors may be overwritten.`, { modal: true }, verb);
		if (ok !== verb) return;
		try {
			await vscode.workspace.saveAll(false);
			const redo = await checkpoints.restore(this.checkpointDir, cwd, id);
			this.post({ ...reply, redo });
		} catch (error) {
			this.post({ ...reply, error: `Could not restore: ${error.message}` });
		}
	}

	async diffCheckpoint(id, relative) {
		const folder = vscode.workspace.workspaceFolders?.[0];
		if (!folder || !relative) return;
		const before = vscode.Uri.from({ scheme: 'yana-checkpoint', path: '/' + relative, query: new URLSearchParams({ id, root: folder.uri.fsPath }).toString() });
		const now = vscode.Uri.joinPath(folder.uri, relative);
		await vscode.commands.executeCommand('vscode.diff', before, now, `${relative} (before this turn ↔ now)`);
	}

	run(options, task) {
		let reply = options.priorReply || '';
		let paused = false;
		let status = 'done';
		let stillWaiting = false;
		const tokens = { input: 0, output: 0 };
		// Diễn biến công cụ của lượt này (không gồm chữ đang stream và số token) để lưu cùng hội thoại và phát lại sau.
		const events = Array.isArray(options.priorEvents) ? [...options.priorEvents] : [];
		this.active = startTurn(
			{ binary: this.binary, cwd: options.cwd, provider: options.provider, model: options.model, resume: options.resume, payload: options.payload },
			event => {
				if (event.type === 'text_delta') {
					reply += event.text || '';
				}
				if (event.type === 'metrics') {
					tokens.input += event.input_tokens || 0;
					tokens.output += event.output_tokens || 0;
				}
				if (event.type === 'awaiting_approval') {
					paused = true;
				}
				if (event.type === 'cancelled') status = 'cancelled';
				if (event.type === 'error') status = 'error';
				// yana-rt từ chối trước khi dùng phiếu duyệt: cho phép bấm duyệt lại.
				if (event.type === 'error' && /approval is still waiting|was paused on provider/.test(event.message || '')) stillWaiting = true;
				if (event.type !== 'text_delta' && event.type !== 'metrics' && events.length < MAX_RAW_EVENTS_PER_TURN) events.push(event);
				if (event.type === 'error' && /cannot persist pending approval/.test(event.message || '')) {
					approvalStore.offer(options.cwd);
				}
				this.post({ type: 'event', event });
			},
			() => {
				this.active = undefined;
				usage.record(this.context, { root: options.cwd, provider: options.provider, model: options.model, ...tokens })
					.catch(() => undefined); // thống kê không được làm hỏng lượt chat

				if (stillWaiting && options.retry) {
					this.pendingTurn = options.retry;
				} else if (paused) {
					this.pendingTurn = { conversationId: options.conversationId, task, reply, events, provider: options.provider, model: options.model, checkpoint: options.checkpoint };
				} else if (options.checkpoint) {
					this.reportChanges(options.cwd, options.checkpoint);
				}
				if (!paused && !(stillWaiting && options.retry) && task && options.conversationId && (reply || events.length > 0)) {
					// Lưu cả lượt chỉ dùng công cụ, bị huỷ hoặc báo lỗi (không có chữ trả lời) để mở lại phiên thấy đủ.
					conversations.appendTurn(options.conversationId, task, reply, { events, status, tokens })
						.catch(error => vscode.window.showErrorMessage(`Yana: could not save the conversation: ${error.message}`));
					if (reply && options.cwd && !this.chat) {
						try {
							const items = edits.propose(reply, options.cwd);
							if (items && items.length > 0) {
								this.post({ type: 'editProposals', items });
							}
						} catch (err) {
							console.warn('Failed to propose edits:', err);
						}
					}
				}
				this.postState();
			},
		);
		this.postState();
	}
}

// Chọn provider/model và lưu API key nằm ở features/models.js (catalog đầy đủ của yana-rt).
function activate(context) {
	require('./features').activateAll(context);
	const panel = new YanaPanel(context);
	const pushEffects = () => panel.postState();
	effects.changes.on('change', pushEffects);
	context.subscriptions.push({ dispose: () => effects.changes.removeListener('change', pushEffects) });
	conversations.setHistoryOpener(() => panel.openHistory());
	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider('yana.panel', panel, { webviewOptions: { retainContextWhenHidden: true } }),
		vscode.workspace.registerTextDocumentContentProvider('yana-checkpoint', {
			provideTextDocumentContent: uri => {
				const query = new URLSearchParams(uri.query);
				return checkpoints.fileAt(panel.checkpointDir, query.get('root') || '', query.get('id') || '', uri.path.slice(1));
			}
		}),
		vscode.commands.registerCommand('yana.focus', () => vscode.commands.executeCommand('yana.panel.focus')),
		vscode.commands.registerCommand('yana.settings.export', () => require('./features/settings-backup').exportSettings(context.extension.packageJSON).catch(error => vscode.window.showErrorMessage(`Backup failed: ${error.message}`))),
		vscode.commands.registerCommand('yana.settings.import', () => require('./features/settings-backup').importSettings(context.extension.packageJSON).catch(error => vscode.window.showErrorMessage(`Restore failed: ${error.message}`))),
		vscode.commands.registerCommand('yana.assistants.get', () => ({
			items: context.globalState.get('yana.assistants.v1', panel.defaultAssistants()),
			selectedId: context.globalState.get('yana.assistants.selected', ''),
		})),
		vscode.commands.registerCommand('yana.assistants.select', id => panel.selectAssistant(String(id))),
		vscode.commands.registerCommand('yana.chat.new', async () => {
			await panel.newConversation();
			await vscode.commands.executeCommand('yana.panel.focus');
		}),
		conversations.onDidChange(() => { panel.showConversation(false); panel.postHistory(false); }),
		// Điền sẵn chữ vào ô chat (dùng khi Design Canvas cũ gửi mô tả sang chat), người dùng tự bấm Send.
		vscode.commands.registerCommand('yana.chat.prefill', async text => {
			await vscode.commands.executeCommand('yana.panel.focus');
			panel.post({ type: 'prefill', text: String(text || '').slice(0, 8000) });
		}),
		vscode.workspace.onDidGrantWorkspaceTrust(() => panel.postState()),
		// Đổi cấu hình hoặc lưu/xoá API key: khung chat nạp lại runtime và trạng thái model.
		changes.listen(['config', 'secrets'], () => panel.refreshRuntime()),
	);
}

function deactivate() {}

module.exports = { activate, deactivate };

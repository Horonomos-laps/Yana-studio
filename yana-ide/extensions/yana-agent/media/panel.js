// Webview của panel Yana. Mọi nội dung động đều đi qua textContent, không dùng innerHTML.
(function () {
	'use strict';
	const vscode = acquireVsCodeApi();
	window.vscode = vscode;
	const app = document.getElementById('app');
	// lastEnd: cách lượt gần nhất kết thúc ('completed' | 'paused' | 'cancelled' | 'error'); hàng đợi chỉ tự gửi tiếp sau 'completed'.
	const ui = { trace: null, reply: null, approval: null, pendingCall: null, tokens: { input: 0, output: 0 }, busy: false, lastEnd: null };
	// Nếu prompt-queue.js không nạp được thì panel vẫn chạy, chỉ mất tính năng xếp hàng (enqueue không thêm gì nên lời nhắc không bị xoá).
	const promptQueue = window.YanaPromptQueue || {
		MAX_ITEMS: 0, create: () => ({ items: [], paused: false, note: '' }), enqueue: state => state, remove: state => state, move: state => state,
		clear: () => ({ items: [], paused: false, note: '' }), pause: state => state, resume: state => state, dropFirst: state => state,
		first: () => undefined, afterTurn: () => 'idle',
	};
	let queue = promptQueue.create();
	let queueSeq = 0;
	const checkpointCards = window.YanaCheckpoints ? window.YanaCheckpoints.create({ el, button, append, post: msg => vscode.postMessage(msg) }) : null;
	const editManager = window.yanaEdits ? window.yanaEdits.create({ el, button, append, post: msg => vscode.postMessage(msg) }) : null;

	function el(tag, className, text) {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	}
	function button(className, label, onClick, title) {
		const node = el('button', className, label);
		node.addEventListener('click', onClick);
		if (title) node.title = title;
		return node;
	}

	function sanitizeMediaSrc(src) {
		if (typeof src !== 'string') return '';
		const trimmed = src.trim();
		// Allow safe base64 images with strict alphabet check
		const base64Match = trimmed.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)$/i);
		if (base64Match) {
			return `data:image/${base64Match[1].toLowerCase()};base64,${base64Match[2]}`;
		}
		// Allow https or vscode-resource URLs
		if (/^(https:|vscode-webview-resource:|vscode-resource:)\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=]+$/i.test(trimmed)) {
			return trimmed;
		}
		return '';
	}

	// ----- khung cố định -----
	const header = el('div', 'header');
	const brand = el('div', 'brand');
	const logoIcon = el('img', 'logo-icon');
	logoIcon.src = document.body.dataset.emblem || '';
	logoIcon.alt = '';
	// Thanh tiêu đề của view (do VS Code vẽ) đã có chữ "Yana AI" và nút Settings, nên header trong panel chỉ
	// giữ logo, trạng thái runtime và các nút hội thoại. Panel thường chỉ rộng ~270px: mọi dòng phải giữ một
	// dòng và cắt bằng "…" thay vì xuống dòng.
	const statusDot = el('span', 'status-dot');
	const statusText = el('span', 'status-label ellipsis');
	const versionBadge = el('span', 'badge mono', '…');
	brand.append(logoIcon, statusDot, statusText, versionBadge);
	const modeSwitch = el('div', 'mode-switch');
	const modeButtons = {
		code: button('mode-switch-btn', 'Code', () => vscode.postMessage({ type: 'mode.set', mode: 'code' }), 'Work in this project folder'),
		chat: button('mode-switch-btn', 'Chat', () => vscode.postMessage({ type: 'mode.set', mode: 'chat' }), 'Everyday chat: no project, read-only, its own history')
	};
	modeSwitch.append(modeButtons.code, modeButtons.chat);
	function showMode(chat) {
		modeButtons.code.setAttribute('aria-pressed', String(!chat));
		modeButtons.chat.setAttribute('aria-pressed', String(chat));
		modeButtons.code.classList.toggle('on', !chat);
		modeButtons.chat.classList.toggle('on', chat);
		document.body.classList.toggle('chat-mode', chat);
	}
	showMode(false);
	header.append(brand, modeSwitch);

	const modelRow = el('div', 'model-row');
	const modelButton = button('model-btn mono', '', () => vscode.postMessage({ type: 'pickModel' }), 'Change provider and model');
	modelRow.append(modelButton, button('ghost mono', 'Key', () => vscode.postMessage({ type: 'setKey' }), 'Save an API key for this provider'));

	// Chính sách thật của yana-rt: đọc file được phép, chạy lệnh luôn cần anh duyệt. Không có nút chế độ
	// Auto/Plan-Only vì runtime chưa hỗ trợ; trước đây chúng hiện như nút bấm được nhưng bị khoá.
	const contextRow = el('div', 'context-row');
	const workspaceText = el('span', 'ellipsis muted');
	const conversationTitle = el('span', 'ellipsis conversation');
	conversationTitle.title = 'Current conversation';
	contextRow.append(el('span', 'policy-badge mono', 'SUPERVISED'), conversationTitle, workspaceText);
	const policyNote = el('div', 'policy-note muted', 'Reads are allowed. Every command waits for your approval.');

	const feed = el('div', 'feed');
	const empty = el('div', 'empty');
	// The word Yana in seven colours that flow (CSS only, see .wordmark).
	const wordmark = el('div', 'wordmark', 'Yana');
	wordmark.setAttribute('role', 'img');
	wordmark.setAttribute('aria-label', 'Yana');
	empty.append(wordmark, el('div', 'empty-title', 'What should we work on?'));
	const recentList = el('div', 'recent');
	const suggestions = el('div', 'suggestions');
	for (const [title, prompt] of [
		['Explain this project', 'Read this folder and explain what the project does, how it is organized and where to start reading.'],
		['Look for a likely bug', 'Find the most fragile places in the code, explain why and propose fixes. Change nothing until I agree.'],
		['Add the missing tests', 'See which parts of the code have no tests, then write tests for the most important one and run them.'],
		['Check for safety problems', 'Review the code for leaked secrets, unchecked input or dangerous commands, and list them by severity.']
	]) {
		suggestions.append(button('suggestion', title, () => { input.value = prompt; input.focus(); input.dispatchEvent(new Event('input')); }));
	}
	empty.append(suggestions, recentList);
	feed.append(empty);

	function renderRecent(items) {
		const recent = (items || []).filter(item => item.turns > 0).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3);
		recentList.replaceChildren();
		if (recent.length === 0) return;
		recentList.append(el('div', 'recent-label', 'Recent'));
		for (const item of recent) {
			const row = button('recent-item', '', () => vscode.postMessage({ type: 'history.open', id: item.id }), item.title);
			row.append(el('span', 'ellipsis', item.title), el('span', 'recent-date', new Date(item.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })));
			recentList.append(row);
		}
		recentList.append(button('recent-all', 'All conversations', () => vscode.postMessage({ type: 'history' })));
	}

	const composer = el('div', 'composer');
	const composerBox = el('div', 'composer-box');
	const attachmentsBar = el('div', 'attachments-bar');
	attachmentsBar.style.display = 'none';
	const queueBar = el('div', 'queue-bar');
	queueBar.style.display = 'none';

	const input = el('textarea', 'input');
	input.rows = 2;
	input.placeholder = 'Work with Yana';

	const fileInput = el('input');
	fileInput.type = 'file';
	fileInput.accept = '*/*';
	fileInput.multiple = true;
	fileInput.style.display = 'none';

	// ----- Popover (+) & Capabilities Menu -----
	let isMenuOpen = false;
	let isPlanMode = false;
	const popover = el('div', 'composer-popover');
	popover.style.display = 'none';

	function toggleMenu(e) {
		if (e) e.stopPropagation();
		isMenuOpen = !isMenuOpen;
		if (isMenuOpen) {
			buildPopover();
			popover.style.display = 'flex';
		} else {
			popover.style.display = 'none';
		}
	}
	function closeMenu() {
		isMenuOpen = false;
		popover.style.display = 'none';
	}
	document.addEventListener('click', e => {
		if (isMenuOpen && !popover.contains(e.target)) closeMenu();
	});
	window.addEventListener('keydown', e => {
		if (e.key === 'Escape') {
			if (isMenuOpen) closeMenu();
			else if (ui.busy) stopTurn();
		}
	});

	function createPopoverItem(icon, label, desc, onClick) {
		const row = el('div', 'popover-item');
		const iconSpan = el('span', 'popover-item-icon');
		iconSpan.append(menuIcon(icon));
		const textCol = el('div', 'popover-item-text');
		const labelSpan = el('div', 'popover-item-label', label);
		const descSpan = el('div', 'popover-item-desc', desc);
		textCol.append(labelSpan, descSpan);
		row.append(iconSpan, textCol);
		row.title = desc; // mô tả dài chuyển sang tooltip
		row.tabIndex = 0;
		row.setAttribute('role', 'button');
		row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); row.click(); } });
		row.addEventListener('click', e => {
			e.stopPropagation();
			onClick();
		});
		return row;
	}

	const MENU_ICONS = {
		'🗂': 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6',
		'📷': 'M4 8h4l2-3h4l2 3h4v11H4zM12 17a3.500 3.500 0 100-7 3.500 3.500 0 000 7z',
		'📁': 'M3 6h6l2 3h10v10H3z',
		'💻': 'M4 5h16v14H4zM8 10l3 2-3 2M13 15h3',
		'🌐': 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18-3-3-3-15 0-18z',
		'🚀': 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
		'🏠': 'M4 11l8-7 8 7M6 10v10h12V10',
		'📎': 'M8 12l6-6a3 3 0 014 4l-8 8a5 5 0 01-7-7l8-8',
		'🎬': 'M3 5h18v12H3zM12 17v4M8 21h8',
		'📊': 'M5 20V11M12 20V4M19 20v-6',
		'🎨': 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
		'⚡': 'M13 3L5 14h6l-1 7 8-11h-6z',
		'💡': 'M13 3L5 14h6l-1 7 8-11h-6z',
		'🤖': 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
		'🎯': 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
		'🧠': 'M6 4h12v16H6zM9 8h6M9 12h6M9 16h3',
		'🛡️': 'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6z',
		'📋': 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
		'🩺': 'M3 12h4l3-7 4 14 3-7h4',
		'📖': 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14'
	};
	function menuIcon(name) {
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('aria-hidden', 'true');
		const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
		path.setAttribute('d', MENU_ICONS[name] || '');
		svg.append(path);
		return svg;
	}

	function buildPopover() {
		popover.replaceChildren();

		const head = el('div', 'popover-head');
		head.append(el('span', 'popover-title', 'Capabilities & Actions'), el('span', 'popover-sub', 'Esc'));
		popover.append(head);

		const sec1 = el('div', 'popover-section');
		sec1.append(el('div', 'popover-section-label', 'ADD TO THIS CHAT'));
		const ask = (icon, label, desc, type) => createPopoverItem(icon, label, desc, () => {
			closeMenu();
			vscode.postMessage({ type });
		});

		sec1.append(
			createPopoverItem('📎', 'Files & Images', 'PDF, Word, PowerPoint, Excel, text, code, images', () => {
				closeMenu();
				fileInput.click();
			}),
			ask('🗂', 'Project Files', 'Pick files from this project', 'addProjectFiles'),
			ask('📷', 'Screenshot', 'Drag over part of the screen (macOS)', 'screenshot'),
			ask('📁', 'Change Project Folder', 'Open another folder', 'openFolder'),
			createPopoverItem('⚡', 'Yana Skills', 'Type / to filter', () => {
				closeMenu();
				window.YanaSlash?.open();
			}),
			createPopoverItem(isPlanMode ? '💡' : '⚡', isPlanMode ? 'Exit Plan Mode (Act Mode)' : 'Plan Mode (Read-Only)', 'Plan only; commands and file writes blocked', () => {
				isPlanMode = !isPlanMode;
				updateModeBadge();
				closeMenu();
			}),
			createPopoverItem('💡', 'Improve Prompt', 'Let the model rewrite your draft; you can undo', () => { closeMenu(); improvePrompt(); }),
			ask('🤖', 'New Agent in Worktree', 'Runs beside this one, on its own branch', 'worktree.new'),
			ask('💻', 'Terminal', 'Open a new terminal', 'openTerminal'),
			ask('🌐', 'Browser', 'Open the built-in browser', 'openBrowser')
		);

		const secCreate = el('div', 'popover-section');
		secCreate.append(el('div', 'popover-section-label', 'CREATE & LEARN'));
		secCreate.append(
			createPopoverItem('🚀','Getting Started Walkthrough', 'Step-by-step introduction and setup wizard', () => {
				closeMenu();
				vscode.postMessage({ type: 'openOnboarding' });
			}),
			createPopoverItem('🏠', 'Yana Home', 'Open the main Yana Home dashboard and hub', () => {
				closeMenu();
				vscode.postMessage({ type: 'home' });
			}),
			createPopoverItem('🎬','Interactive Slide Deck', 'Generate 16:9 presentation slides (/deck)', () => {
				closeMenu();
				input.value = '/deck ';
				input.focus();
			}),
			createPopoverItem('📊', 'Yana Office (Slides & Docs)', 'Write slides, preview Marp, export PDF, PPTX, Word, Excel', () => {
				closeMenu();
				vscode.postMessage({ type: 'openOffice' });
			}),
			createPopoverItem('🎨', 'Design Canvas', 'Open visual UI design canvas sandbox', () => {
				closeMenu();
				vscode.postMessage({ type: 'newCanvas' });
			})
		);

		const sec2 = el('div', 'popover-section');
		sec2.append(el('div', 'popover-section-label', 'PROJECT & GOVERNANCE'));

		sec2.append(
			createPopoverItem('🤖', 'Assistant Profiles', 'In use: ' + (window.YanaAssistants?.getSelectedAssistant()?.name || 'Default Assistant'), () => {
				closeMenu();
				window.YanaAssistants?.openAssistantManager();
			}),
			createPopoverItem('🎯', 'Tasks & Milestones', 'View task DAG, dependencies, and evidence', () => {
				closeMenu();
				vscode.postMessage({ type: 'openTasks' });
			}),
			createPopoverItem('🧠', 'Project Memory', 'View rules, facts, and AGENTS.md guidelines', () => {
				closeMenu();
				vscode.postMessage({ type: 'openMemory' });
			}),
			createPopoverItem('🛡️', 'Permissions & Leases', 'Manage authority, pending approvals, and leases', () => {
				closeMenu();
				vscode.postMessage({ type: 'openPermissions' });
			}),
			createPopoverItem('📋', 'Audit Chain Log', 'View immutable audit trail and security events', () => {
				closeMenu();
				window.YanaAuditView?.openAuditLog();
			}),
			createPopoverItem('🩺', 'Yana Doctor Diagnostics', 'Run project health and drift verification (/verify)', () => {
				closeMenu();
				window.YanaAuditView?.openDoctorScan();
			}),
			createPopoverItem('📖', 'User Guide', 'Open step-by-step manual and documentation', () => {
				closeMenu();
				vscode.postMessage({ type: 'openGuide' });
			})
		);

		popover.append(sec1, secCreate, sec2);
	}

	const composerTools = el('div', 'composer-tools');

	const toolsLeft = el('div', 'composer-tools-left');
	const plusBtn = button('plus-btn', '+', toggleMenu, 'Capabilities & actions (+)');
	const modeBadge = button('mode-badge act', '', () => {
		isPlanMode = !isPlanMode;
		updateModeBadge();
	}, 'Click to toggle Plan Mode vs Act Mode');
	function updateModeBadge() {
		modeBadge.replaceChildren();
		const icon = el('span', 'mode-badge-icon', isPlanMode ? '💡' : '⚡');
		const label = el('span', 'mode-badge-text', isPlanMode ? 'Plan' : 'Act');
		modeBadge.append(icon, label);
		modeBadge.className = isPlanMode ? 'mode-badge plan' : 'mode-badge act';
		modeBadge.hidden = !isPlanMode;
	}
	updateModeBadge();

	const assistantChip = window.YanaAssistants ? window.YanaAssistants.createSelectorElement() : el('span');
	const modelPickerBtn = button('model-chip', '', event => {
		event.stopPropagation();
		if (modelMenu.isConnected) return modelMenu.remove();
		vscode.postMessage({ type: 'listModels' });
	}, 'Change provider and model');

	// Nút mức suy luận: luôn hiện; model không nhận thì các mức bị khoá và có lý do.
	const EFFORTS = [['', 'Default'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra High']];
	const effortMenu = el('div', 'composer-popover model-menu effort-menu');
	const effortBtn = button('model-chip effort-chip', '', event => {
		event.stopPropagation();
		if (effortMenu.isConnected) return effortMenu.remove();
		effortMenu.replaceChildren(el('div', 'model-menu-title', 'Effort'));
		const slider = ui.effortAvailable ? window.AntigravityCodexEffortSlider : undefined;
		if (!slider) listEfforts();
		if (!ui.effortAvailable && ui.effortNote) effortMenu.append(el('div', 'effort-note', ui.effortNote));
		composerBox.append(effortMenu);
		if (slider) mountEffortSlider(slider);
	}, 'Reasoning effort');
	function listEfforts() {
		for (const [value, label] of EFFORTS) {
			const item = button('model-menu-item', '', () => { effortMenu.remove(); setEffort(value); });
			item.disabled = !ui.effortAvailable || (value === 'xhigh' && !ui.effortXhigh);
			if (value === 'xhigh' && !ui.effortXhigh) item.title = 'This model does not take Extra High';
			item.append(el('span', '', label), el('span', 'model-menu-check', ui.effort === value ? '✓' : ''));
			effortMenu.append(item);
		}
	}
	// Obsidian Prism's slider (vendor/obsidian-prism). It needs to be in the page before it can measure itself.
	function mountEffortSlider(slider) {
		const reset = button('model-menu-item', '', () => { effortMenu.remove(); setEffort(''); });
		reset.append(el('span', '', 'Default'), el('span', 'model-menu-check', ui.effort ? '' : '✓'));
		const value = el('div', 'effort-value');
		const seatBox = el('div', 'effort-slider-box');
		const levels = EFFORTS.filter(([id]) => id && (id !== 'xhigh' || ui.effortXhigh));
		// Their Claude look has its own purple that ignores the chosen colour; it is used only when asked for.
		const followModel = ui.provider === 'anthropic' && ui.fx?.accent === 'follow';
		const label = id => (levels.find(([level]) => level === id) || ['', 'Default'])[1];
		value.textContent = label(ui.effort);
		effortMenu.append(value, seatBox, reset);
		try {
			slider.mountCodexEffortSlider({
				container: seatBox,
				seat: { effortLevels: levels.map(([effort, name]) => ({ effort, label: name })), currentEffort: ui.effort || 'medium', baseName: followModel ? 'claude' : '', isClaude: followModel },
				onCommit: item => { value.textContent = item.label; setEffort(item.effort); }
			});
			seatBox.querySelector('[role="slider"]')?.focus();
		} catch (error) {
			console.warn('effort slider unavailable:', error.message);
			value.remove();
			seatBox.remove();
			reset.remove();
			listEfforts();
		}
	}
	document.addEventListener('click', event => { if (!effortMenu.contains(event.target)) effortMenu.remove(); });
	window.addEventListener('keydown', event => { if (event.key === 'Escape') effortMenu.remove(); });
	function showEffort() {
		const label = (EFFORTS.find(([value]) => value === ui.effort) || EFFORTS[0])[1];
		effortBtn.textContent = ui.effortAvailable && ui.effort ? label + ' ⌄' : 'Effort ⌄';
		effortBtn.classList.toggle('off', !ui.effortAvailable);
	}
	function setEffort(value) {
		ui.effort = value;
		try { localStorage.setItem('yana.effort', value); } catch (_) {}
		vscode.postMessage({ type: 'effort', value });
		showEffort();
	}
	try { ui.effort = localStorage.getItem('yana.effort') || ''; } catch (_) { ui.effort = ''; }
	vscode.postMessage({ type: 'effort', value: ui.effort });

	// ----- Bảng chọn model nổi trên ô nhập -----
	const modelMenu = el('div', 'composer-popover model-menu');
	document.addEventListener('click', event => { if (!modelMenu.contains(event.target)) modelMenu.remove(); });
	window.addEventListener('keydown', event => { if (event.key === 'Escape') modelMenu.remove(); });
	window.addEventListener('message', event => {
		const data = event.data || {};
		if (data.type !== 'modelMenu') return;
		const row = (label, checked, onClick) => {
			const item = button('model-menu-item', '', () => { modelMenu.remove(); onClick(); });
			item.append(el('span', 'ellipsis', label), el('span', 'model-menu-check', checked ? '✓' : ''));
			return item;
		};
		const choose = model => () => vscode.postMessage({ type: 'selectModel', provider: data.provider, model });
		const list = el('div', 'model-menu-list');
		list.append(row('Provider default', !data.current, choose('')));
		const grid = window.YanaModelGrid?.create({ el, button, onPick: id => { modelMenu.remove(); choose(id)(); } }).render({ models: data.models, details: data.details, current: data.current });
		if (!grid) for (const id of data.models) list.append(row(id, id === data.current, choose(id)));
		modelMenu.classList.toggle('as-grid', Boolean(grid));
		modelMenu.replaceChildren(el('div', 'model-menu-title', data.label), list, ...(grid ? [grid.root] : []),
			row('Change provider or enter a model…', false, () => vscode.postMessage({ type: 'pickModel' })),
			row('View usage', false, () => vscode.postMessage({ type: 'openUsage' })));
		composerBox.append(modelMenu);
		(grid ? grid.focus() : list.querySelector('button')?.focus());
	});
	const keyBtn = button('ghost-chip', 'Key', () => vscode.postMessage({ type: 'setKey' }), 'Save an API key for this provider');

	const toolsRight = el('div', 'composer-tools-right');
	const footerTokens = el('span', 'muted mono ellipsis tokens-label', '0 in · 0 out');
	footerTokens.title = 'Tokens reported by the provider for this conversation';

	const micBtn = button('dictate-mic', '', () => startDictation(), 'Dictate on this Mac');
	// ----- Đọc chính tả (features/dictate.js): mic, ngôn ngữ, huỷ và xong -----
	const SVG = 'http://www.w3.org/2000/svg';
	const micIcon = document.createElementNS(SVG, 'svg');
	micIcon.setAttribute('viewBox', '0 0 24 24');
	const micPath = document.createElementNS(SVG, 'path');
	micPath.setAttribute('d', 'M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM6 11a6 6 0 0012 0M12 17v4');
	micIcon.append(micPath);
	micBtn.append(micIcon);

	const LANGUAGES = [['vi-VN', 'Tiếng Việt'], ['en-US', 'English'], ['ko-KR', '한국어']];
	const remember = (key, value) => { try { localStorage.setItem(key, value); } catch (_) {} };
	const recall = key => { try { return localStorage.getItem(key) || ''; } catch (_) { return ''; } };
	const audio = {
		locale: LANGUAGES.some(([id]) => id === recall('yana.dictation.locale')) ? recall('yana.dictation.locale') : 'vi-VN',
		microphone: recall('yana.dictation.microphone'),
		speaker: recall('yana.speech.speaker')
	};

	// ----- Cài đặt âm thanh: micro, ngôn ngữ, loa -----
	const audioMenu = el('div', 'composer-popover model-menu audio-menu');
	let devices = { microphones: [], speakers: [] };
	function renderAudioMenu() {
		const list = el('div', 'model-menu-list');
		const section = (title, key, storage, options) => {
			list.append(el('div', 'model-menu-title', title));
			for (const [value, label] of options) {
				const item = button('model-menu-item', '', event => {
					event.stopPropagation();
					audio[key] = value;
					remember(storage, value);
					renderAudioMenu();
				});
				item.append(el('span', 'ellipsis', label), el('span', 'model-menu-check', audio[key] === value ? '✓' : ''));
				list.append(item);
			}
		};
		section('Microphone', 'microphone', 'yana.dictation.microphone', [['', 'System default'], ...devices.microphones.map(d => [d.id, d.name])]);
		section('Language', 'locale', 'yana.dictation.locale', LANGUAGES);
		section('Speaker (Speak button)', 'speaker', 'yana.speech.speaker', [['', 'System default'], ...devices.speakers.map(name => [name, name])]);
		audioMenu.replaceChildren(list);
	}
	const languageBtn = button('dictate-lang', '⌄', event => {
		event.stopPropagation();
		if (audioMenu.isConnected) return audioMenu.remove();
		renderAudioMenu();
		composerBox.append(audioMenu);
		vscode.postMessage({ type: 'audio.devices' });
	}, 'Audio settings: microphone, language, speaker');
	document.addEventListener('click', event => { if (!audioMenu.contains(event.target)) audioMenu.remove(); });
	window.addEventListener('keydown', event => { if (event.key === 'Escape') audioMenu.remove(); });
	window.addEventListener('message', ({ data }) => {
		if (data?.type !== 'audioDevices') return;
		devices = data;
		if (audioMenu.isConnected) renderAudioMenu();
	});
	const cancelBtn = button('dictate-action', '✕', () => endDictation(true), 'Cancel dictation');
	const doneBtn = button('dictate-action', '✓', () => endDictation(false), 'Finish dictation');
	let dictation = null; // { base, cancelled }
	function showDictating(active) {
		cancelBtn.hidden = doneBtn.hidden = !active;
		micBtn.hidden = languageBtn.hidden = sendBtn.hidden = active;
		composerBox.classList.toggle('dictating', active);
	}
	function startDictation() {
		if (dictation) return;
		dictation = { base: input.value, cancelled: false };
		input.placeholder = 'Starting the microphone...';
		input.readOnly = true; // chữ đang về không được đè lên chữ gõ tay
		showDictating(true);
		vscode.postMessage({ type: 'dictate.start', locale: audio.locale, device: audio.microphone });
	}
	function endDictation(cancel) {
		if (!dictation) return;
		dictation.cancelled = cancel;
		if (cancel) input.value = dictation.base;
		vscode.postMessage({ type: 'dictate.stop' });
	}
	function closeDictation(notice) {
		dictation = null;
		input.readOnly = false;
		input.placeholder = notice || 'Work with Yana';
		showDictating(false);
		input.dispatchEvent(new Event('input'));
		input.focus();
	}
	window.addEventListener('message', ({ data }) => {
		if (data?.type !== 'speech' || data.phase !== 'done') return;
		for (const node of document.querySelectorAll('.speak-active')) { node.textContent = 'Speak'; node.classList.remove('speak-active'); }
	});
	window.addEventListener('message', ({ data }) => {
		if (data?.type !== 'dictation' || !dictation) return;
		if (data.phase === 'listening') input.placeholder = data.online ? 'Listening (Apple online recognition)...' : 'Listening...';
		else if (data.phase === 'text' && !dictation.cancelled) {
			const gap = dictation.base && !/\s$/.test(dictation.base) ? ' ' : '';
			input.value = dictation.base + gap + data.text;
		} else if (data.phase === 'done') closeDictation();
		else if (data.phase === 'error') closeDictation(data.reason === 'no-on-device-model'
			? 'This language has no on-device model. Turn off yana.dictation.onDeviceOnly or add it in System Settings > Keyboard > Dictation.'
			: 'Dictation failed: ' + data.reason);
	});
	window.addEventListener('keydown', event => { if (event.key === 'Escape' && dictation) endDictation(true); });

	const sendBtn = button('send-btn primary', '→', submit, 'Send (Enter)');
	sendBtn.title = 'Send (Enter), Shift+Enter for new line';

	showEffort();
	toolsLeft.append(plusBtn, modelPickerBtn, effortBtn, keyBtn, modeBadge); // Act/Plan và trợ lý đổi trong menu +
	toolsRight.append(footerTokens, micBtn, languageBtn, cancelBtn, doneBtn, sendBtn);
	showDictating(false);
	micBtn.hidden = languageBtn.hidden = true; // hiện khi state báo đọc chính tả dùng được

	composerTools.append(toolsLeft, toolsRight);

	window.YanaVoice?.init(input);
	window.YanaMentions?.init(input);
	window.YanaSlash?.init(input, composerBox, message => vscode.postMessage(message));

	composerBox.append(popover, window.YanaVoice ? window.YanaVoice.getIndicatorElement() : el('div'), attachmentsBar, input, composerTools, fileInput);
	// Dòng ngữ cảnh và chính sách nằm liền ô nhập, như một thẻ phía trên nó.
	const approvalDock = el('div', 'approval-dock');
	const contextMeter = el('div', 'context-meter');
	const contextFill = el('span', 'context-meter-fill');
	const contextText = el('span', 'context-meter-text');
	const contextTrack = el('span', 'context-meter-track');
	contextTrack.append(contextFill);
	contextMeter.append(contextTrack, contextText);
	contextMeter.hidden = true;
	let usage; // created once the meter is in the page, see below
	let companion; // the rabbit above the chat box
	let horizon; // the glow behind an empty chat, created below once the feed exists
	composer.append(approvalDock, queueBar, contextRow, composerBox, contextMeter, policyNote);
	horizon = window.YanaHorizon?.create({ host: document.getElementById('app'), isEmpty: () => empty.isConnected, options: () => ui.fx || {} });
	new MutationObserver(() => { if (!empty.isConnected) horizon?.sync(); }).observe(feed, { childList: true });
	companion = window.YanaCompanion?.create({ host: composerBox, image: document.body.dataset.emblem || '', enabled: () => ui.companion !== false, species: () => ui.fx.companionSpecies });
	usage = window.YanaUsage?.create({ el, button, anchor: contextMeter, fill: contextFill, text: contextText, post: message => vscode.postMessage(message) });

	app.append(header, feed, composer);

	// ----- hành vi đính kèm ảnh & file đa định dạng (ảnh, PDF, PPT, DOC, code) -----
	let attachedItems = [];

	function formatBytes(bytes) {
		if (!bytes || bytes <= 0) return '0 B';
		if (bytes < 1024) return bytes + ' B';
		if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
		return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
	}

	function isImageFile(file) {
		if (file.type && file.type.startsWith('image/')) return true;
		const name = (file.name || '').toLowerCase();
		return /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(name);
	}

	function getImageMimeType(file) {
		if (file.type && file.type.startsWith('image/')) return file.type;
		const name = (file.name || '').toLowerCase();
		if (/\.jpe?g$/i.test(name)) return 'image/jpeg';
		if (/\.webp$/i.test(name)) return 'image/webp';
		if (/\.gif$/i.test(name)) return 'image/gif';
		if (/\.svg$/i.test(name)) return 'image/svg+xml';
		return 'image/png';
	}

	function getFileCategory(name, mime) {
		const ext = (name.split('.').pop() || '').toLowerCase();
		if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext) || mime?.startsWith('image/')) {
			return { type: 'image', icon: '🖼️', label: 'Image' };
		}
		if (ext === 'pdf' || mime === 'application/pdf') {
			return { type: 'pdf', icon: '📑', label: 'PDF' };
		}
		if (['ppt', 'pptx'].includes(ext) || mime?.includes('presentation')) {
			return { type: 'presentation', icon: '📊', label: 'PPT' };
		}
		if (['doc', 'docx'].includes(ext) || mime?.includes('word')) {
			return { type: 'document', icon: '📄', label: 'DOC' };
		}
		if (['xls', 'xlsx', 'csv'].includes(ext) || mime?.includes('sheet')) {
			return { type: 'spreadsheet', icon: '📈', label: 'SHEET' };
		}
		if (['txt', 'md', 'markdown', 'json', 'py', 'js', 'ts', 'jsx', 'tsx', 'rs', 'go', 'html', 'css', 'sql', 'yaml', 'yml', 'toml', 'sh'].includes(ext)) {
			return { type: 'text', icon: '📝', label: 'CODE' };
		}
		return { type: 'file', icon: '📁', label: 'FILE' };
	}

	function handleFiles(files) {
		for (const file of files) {
			if (attachedItems.length >= 8) break;
			const name = file.name || 'attachment';
			const ext = (name.split('.').pop() || '').toLowerCase();
			const mimeType = file.type || '';
			const cat = getFileCategory(name, mimeType);
			const filePath = file.path || '';

			if (cat.type === 'image') {
				const imgMime = getImageMimeType(file);
				const reader = new FileReader();
				reader.onload = () => {
					const dataUrl = String(reader.result || '');
					const base64Data = dataUrl.split(',')[1];
					if (!base64Data) return;
					attachedItems.push({
						isImage: true,
						category: cat,
						mimeType: imgMime,
						data: base64Data,
						name,
						size: file.size || 0,
						url: dataUrl,
						path: filePath,
					});
					renderAttachments();
				};
				reader.readAsDataURL(file);
			} else if (cat.type === 'text' && file.size < 1024 * 1024) {
				const reader = new FileReader();
				reader.onload = () => {
					attachedItems.push({
						isImage: false,
						category: cat,
						mimeType: mimeType || 'text/plain',
						textContent: String(reader.result || ''),
						name,
						ext,
						size: file.size || 0,
						path: filePath,
					});
					renderAttachments();
				};
				reader.readAsText(file);
			} else {
				const reader = new FileReader();
				reader.onload = () => {
					const dataUrl = String(reader.result || '');
					const base64Data = dataUrl.split(',')[1];
					attachedItems.push({
						isImage: false,
						category: cat,
						mimeType: mimeType || 'application/octet-stream',
						data: base64Data,
						name,
						ext,
						size: file.size || 0,
						path: filePath,
					});
					renderAttachments();
				};
				if (file.size < 25 * 1024 * 1024) {
					reader.readAsDataURL(file);
				} else {
					attachedItems.push({
						isImage: false,
						category: cat,
						mimeType: mimeType || 'application/octet-stream',
						name,
						ext,
						size: file.size || 0,
						path: filePath,
					});
					renderAttachments();
				}
			}
		}
	}

	function attachImageObj(img) {
		if (attachedItems.length >= 8 || !img?.data) return;
		attachedItems.push({
			isImage: true,
			category: getFileCategory(img.name || 'image.png', img.mimeType || 'image/png'),
			mimeType: img.mimeType || 'image/png',
			data: img.data,
			name: img.name || 'image',
			size: img.size || 0,
			url: img.url || `data:${img.mimeType || 'image/png'};base64,${img.data}`,
			path: img.path || '',
		});
		renderAttachments();
	}

	function attachFileObj(file) {
		if (attachedItems.length >= 8 || !file?.name) return;
		const cat = getFileCategory(file.name, file.mimeType || '');
		attachedItems.push({
			isImage: false,
			category: cat,
			name: file.name,
			ext: file.ext || (file.name.split('.').pop() || '').toLowerCase(),
			size: file.size || 0,
			path: file.path || '',
			textContent: file.textContent,
			data: file.data,
			mimeType: file.mimeType || 'application/octet-stream'
		});
		renderAttachments();
	}

	function insertTextAtCursor(textToInsert) {
		const start = input.selectionStart || input.value.length;
		const end = input.selectionEnd || input.value.length;
		input.value = input.value.substring(0, start) + textToInsert + input.value.substring(end);
		input.selectionStart = input.selectionEnd = start + textToInsert.length;
		input.focus();
	}

	function renderAttachments() {
		attachmentsBar.replaceChildren();
		if (attachedItems.length === 0) {
			attachmentsBar.style.display = 'none';
			return;
		}
		attachmentsBar.style.display = 'flex';
		attachedItems.forEach((item, idx) => {
			if (item.isImage) {
				const chip = el('div', 'attachment-chip');
				const thumb = el('img', 'attachment-thumb');
				const safeSrc = sanitizeMediaSrc(item.url || `data:${item.mimeType};base64,${item.data}`);
				if (safeSrc) {
					thumb.setAttribute('src', safeSrc);
				}
				thumb.alt = item.name || 'image';
				const removeBtn = el('button', 'attachment-remove', '×');
				removeBtn.title = 'Remove';
				removeBtn.addEventListener('click', e => {
					e.stopPropagation();
					attachedItems.splice(idx, 1);
					renderAttachments();
				});
				chip.append(thumb, removeBtn);
				attachmentsBar.append(chip);
			} else {
				const chip = el('div', 'attachment-chip file-chip');
				chip.title = `${item.name} (${formatBytes(item.size)})`;
				const icon = el('span', 'attachment-file-icon', item.category.icon);
				const name = el('span', 'attachment-file-name', item.name);
				const size = el('span', 'attachment-file-size mono', formatBytes(item.size));
				const removeBtn = el('button', 'attachment-remove', '×');
				removeBtn.title = 'Remove';
				removeBtn.addEventListener('click', e => {
					e.stopPropagation();
					attachedItems.splice(idx, 1);
					renderAttachments();
				});
				chip.append(icon, name, size, removeBtn);
				attachmentsBar.append(chip);
			}
		});
		if (attachedItems.length > 1) {
			const clearAll = el('button', 'attachment-clear-all', 'Clear all');
			clearAll.title = 'Remove all attachments';
			clearAll.addEventListener('click', e => {
				e.stopPropagation();
				attachedItems.length = 0;
				renderAttachments();
				input.focus();
			});
			attachmentsBar.append(clearAll);
		}
	}

	// Backspace on an empty composer removes the most recent attachment (like most chat apps).
	input.addEventListener('keydown', event => {
		if (event.key === 'Backspace' && !input.value && attachedItems.length > 0 && !event.isComposing) {
			event.preventDefault();
			attachedItems.pop();
			renderAttachments();
		}
	});

	fileInput.addEventListener('change', () => {
		handleFiles(Array.from(fileInput.files || []));
		fileInput.value = '';
	});

	input.addEventListener('paste', event => {
		const items = Array.from(event.clipboardData?.items || []);
		const pastedFiles = [];
		for (const item of items) {
			if (item.kind === 'file') {
				const file = item.getAsFile();
				if (file) pastedFiles.push(file);
			}
		}
		if (pastedFiles.length > 0) {
			event.preventDefault();
			handleFiles(pastedFiles);
		}
	});

	const dropZone = el('div', 'drop-zone');
	dropZone.append(el('div', 'drop-zone-label', 'Drop files here to add them to the chat'));
	document.body.append(dropZone);
	let dragCounter = 0;
	function showDropZone(on) {
		dropZone.classList.toggle('on', on);
		composerBox.classList.toggle('drag-over', on);
	}
	function handleDragDrop(event) {
		// The mic button drags with text/plain 'mic'; leave that to the toolbar's own drop handler.
		if (event.dataTransfer?.getData('text/plain') === 'mic') {
			dragCounter = 0;
			showDropZone(false);
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		dragCounter = 0;
		showDropZone(false);

		const dt = event.dataTransfer;
		if (!dt) return;

		// 1. Check raw File objects (from Finder or desktop)
		const rawFiles = Array.from(dt.files || []);
		if (rawFiles.length > 0) {
			handleFiles(rawFiles);
			return;
		}

		// 2. Check items for files
		if (dt.items && dt.items.length > 0) {
			const itemFiles = [];
			for (const item of dt.items) {
				if (item.kind === 'file') {
					const f = item.getAsFile();
					if (f) itemFiles.push(f);
				}
			}
			if (itemFiles.length > 0) {
				handleFiles(itemFiles);
				return;
			}
		}

		// 3. Check VS Code uri-list or text (from VS Code file tree explorer)
		const uriList = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
		if (uriList) {
			const lines = uriList.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
			for (const uri of lines) {
				vscode.postMessage({ type: 'droppedUri', uri });
			}
		}
	}

	// Capture phase on purpose: VS Code's webview bootstrap sends `drag-start` to the workbench (which then takes the
	// drop and opens the file in an editor) unless the event is already defaultPrevented when its own listener runs.
	window.addEventListener('dragenter', event => {
		event.preventDefault();
		dragCounter++;
		showDropZone(true);
	}, true);
	window.addEventListener('dragover', event => {
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
		showDropZone(true);
	}, true);
	window.addEventListener('dragleave', () => {
		dragCounter--;
		if (dragCounter <= 0) {
			dragCounter = 0;
			showDropZone(false);
		}
	}, true);
	window.addEventListener('drop', handleDragDrop, true);

	// Gom nội dung đang soạn thành một lời nhắc; không xoá ô nhập, việc xoá do bên gọi quyết định (gửi hay xếp hàng).
	function collectPayload() {
		let text = input.value.trim();
		const imagesToSend = attachedItems.filter(i => i.isImage).map(img => ({
			mimeType: img.mimeType,
			data: img.data,
			name: img.name
		}));
		const filesToSend = attachedItems.filter(i => !i.isImage).map(f => ({
			name: f.name,
			size: f.size,
			path: f.path || '',
			mimeType: f.mimeType,
			category: f.category?.label || 'File',
			textContent: f.textContent,
			data: f.data
		}));

		if (!text && imagesToSend.length === 0 && filesToSend.length === 0) return null;

		if (text.startsWith('/deck ') || text.startsWith('/presentation ') || text.startsWith('/slide ')) {
			const topic = text.replace(/^\/(deck|presentation|slide)\s+/, '').trim();
			text = `Create a presentation slide deck on the topic: "${topic}".\nOutput your response containing an interactive presentation using a \`\`\`slide-deck code block with JSON structure: {"title": "${topic}", "theme": "dark", "slides": [{"title": "...", "subtitle": "...", "bullets": ["..."], "notes": "..."}]}.`;
		} else if (!text && filesToSend.length > 0) {
			const hasPresentation = filesToSend.some(f => /\.(pptx?|key|odp)$/i.test(f.name));
			const hasPdf = filesToSend.some(f => /\.pdf$/i.test(f.name));
			if (hasPresentation) {
				text = `Review and analyze the attached presentation file(s): ${filesToSend.map(f => f.name).join(', ')}.`;
			} else if (hasPdf) {
				text = `Read and analyze the attached document(s): ${filesToSend.map(f => f.name).join(', ')}.`;
			} else {
				text = `Analyze the attached file(s): ${filesToSend.map(f => f.name).join(', ')}.`;
			}
		}

		return { text, images: imagesToSend, files: filesToSend, mode: isPlanMode ? 'plan' : 'act' };
	}
	function clearComposer() {
		input.value = '';
		attachedItems = [];
		renderAttachments();
	}
	function sendPayload(payload) {
		ui.lastEnd = null;
		ui.lastRequest = payload.text;
		ui.suggestId = '';
		suggestRow.remove();
		ui.turnMode = payload.mode;
		vscode.postMessage({ type: 'send', text: payload.text, images: payload.images, files: payload.files, mode: payload.mode });
	}
	// After a Plan Mode reply: one button leaves Plan Mode and asks Yana to carry the plan out.
	function offerPlanRun() {
		ui.turnMode = null;
		const bar = el('div', 'plan-run');
		bar.append(
			el('span', 'plan-run-text', 'Happy with this plan?'),
			button('plan-run-go', 'Run this plan', () => {
				if (ui.busy) return;
				bar.remove();
				isPlanMode = false;
				updateModeBadge();
				sendPayload({ text: 'Carry out the plan above, step by step.', images: [], files: [], mode: 'act' });
			}, 'Leave Plan Mode and let Yana make the changes; each command and file write still asks you first'),
			button('plan-run-edit', 'Keep planning', () => { bar.remove(); input.focus(); }, 'Stay in Plan Mode')
		);
		append(bar);
	}
	// ----- Menu chuột phải trên chữ đã chọn: sao chép, trích vào ô nhập, hỏi nhanh bên lề -----
	const ctxMenu = el('div', 'ctx-menu');
	ctxMenu.hidden = true;
	document.body.append(ctxMenu);
	const sideCard = el('div', 'side-ask');
	sideCard.hidden = true;
	let sideSeq = 0;
	const closeCtx = () => { ctxMenu.hidden = true; };
	function ctxItem(label, onClick) {
		const item = button('ctx-item', label, () => { closeCtx(); onClick(); });
		item.setAttribute('role', 'menuitem');
		return item;
	}
	function openSide(quote) {
		const id = 'side' + (++sideSeq);
		const question = el('input', 'side-input');
		question.placeholder = 'Ask about this text (nothing is added to the chat)';
		const answer = el('div', 'side-answer');
		const ask = button('side-go', 'Ask', () => {
			if (!question.value.trim()) return;
			answer.textContent = 'Thinking...';
			vscode.postMessage({ type: 'side.ask', id, quote, question: question.value });
		});
		question.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); ask.click(); } });
		const use = button('side-use', 'Use in prompt', () => { input.value = (input.value ? input.value + '\n' : '') + answer.textContent; input.focus(); input.dispatchEvent(new Event('input')); });
		const close = button('side-close', 'Close', () => { sideCard.hidden = true; sideCard.dataset.id = ''; });
		sideCard.dataset.id = id;
		sideCard.replaceChildren(el('div', 'side-quote', quote.length > 160 ? quote.slice(0, 159) + '…' : quote), question, el('div', 'side-actions'), answer);
		sideCard.querySelector('.side-actions').append(ask, use, close);
		sideCard.hidden = false;
		composerBox.before(sideCard);
		question.focus();
	}
	function showAside(data) {
		if (sideCard.dataset.id !== data.id) return;
		sideCard.querySelector('.side-answer').textContent = data.error ? data.error : data.text;
	}
	feed.addEventListener('contextmenu', event => {
		const selected = String(window.getSelection?.()?.toString() || '').trim();
		if (!selected || !feed.contains(window.getSelection().anchorNode)) return;
		event.preventDefault();
		ctxMenu.replaceChildren(
			ctxItem('Copy', () => navigator.clipboard?.writeText(selected)),
			ctxItem('Quote in prompt', () => { input.value = (input.value ? input.value + '\n' : '') + selected.split('\n').map(line => '> ' + line).join('\n') + '\n'; input.focus(); input.dispatchEvent(new Event('input')); }),
			ctxItem('Ask on the side', () => openSide(selected)));
		ctxMenu.style.left = Math.min(event.clientX, window.innerWidth - 180) + 'px';
		ctxMenu.style.top = Math.min(event.clientY, window.innerHeight - 120) + 'px';
		ctxMenu.hidden = false;
	});
	document.addEventListener('click', closeCtx);
	window.addEventListener('keydown', event => { if (event.key === 'Escape') closeCtx(); });

	// ----- Moving through the turns: Alt+Up / Alt+Down, and Alt+O for an outline -----
	const turnNodes = () => [...feed.querySelectorAll('.intent, .user-intent, [data-role="user"]')];
	const outline = el('div', 'turn-outline');
	outline.hidden = true;
	document.body.append(outline);
	function jumpTurn(direction) {
		const turns = turnNodes();
		if (!turns.length) return;
		const top = feed.getBoundingClientRect().top + 8;
		const current = turns.filter(node => node.getBoundingClientRect().top <= top + 1).length - 1;
		const target = turns[Math.max(0, Math.min(turns.length - 1, current + direction))];
		target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
	}
	function toggleOutline() {
		if (!outline.hidden) { outline.hidden = true; return; }
		const turns = turnNodes();
		outline.replaceChildren(...(turns.length ? turns.map((node, index) => button('turn-outline-item', `${index + 1}. ${(node.textContent || '').replace(/^\s*OPERATOR INTENT\s*([\d:.,\sAPMapm]*)/, '').trim().slice(0, 70)}`, () => { outline.hidden = true; node.scrollIntoView({ block: 'start' }); })) : [el('div', 'turn-outline-empty', 'No messages yet')]));
		outline.hidden = false;
	}
	window.addEventListener('keydown', event => {
		if (!event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); jumpTurn(event.key === 'ArrowUp' ? -1 : 1); }
		else if (event.key.toLowerCase() === 'o' || event.code === 'KeyO') { event.preventDefault(); toggleOutline(); }
		else if (event.key === 'Escape') outline.hidden = true;
	});
	document.addEventListener('click', event => { if (!outline.contains(event.target)) outline.hidden = true; });

	// ----- Gợi ý câu hỏi tiếp theo (tuỳ chọn yana.suggestions) -----
	const suggestRow = el('div', 'suggest-row');
	function showSuggestions(data) {
		if (data.id !== ui.suggestId || !data.items?.length) return;
		suggestRow.replaceChildren(...data.items.map(text => button('suggest-chip', text, () => { suggestRow.remove(); input.value = text; input.focus(); input.dispatchEvent(new Event('input')); })));
		feed.append(suggestRow);
	}
	function askForSuggestions() {
		if (!ui.suggestions || !ui.lastRequest || !ui.replyText) return;
		ui.suggestId = 'sg' + Date.now();
		vscode.postMessage({ type: 'suggest', id: ui.suggestId, request: ui.lastRequest, reply: ui.replyText });
	}

	let enhancing = false;
	const enhanceBar = el('div', 'plan-run enhance-bar');
	function showEnhance(text, ...actions) {
		enhanceBar.replaceChildren(el('span', 'plan-run-text', text), ...actions);
		composerBox.before(enhanceBar);
	}
	function improvePrompt() {
		if (enhancing) return;
		if (!input.value.trim()) return showEnhance('Write a draft first, then choose Improve Prompt.');
		enhancing = true;
		showEnhance('Improving your prompt...');
		vscode.postMessage({ type: 'enhance', text: input.value });
	}
	function applyEnhanced(data) {
		enhancing = false;
		if (data.error) return showEnhance(data.error);
		// The person may have kept typing: never overwrite that.
		if (input.value !== data.original) return showEnhance('Your draft changed, so it was left as it is.');
		const set = text => { input.value = text; input.focus(); input.dispatchEvent(new Event('input')); };
		set(data.text);
		showEnhance('Prompt improved.', button('plan-run-edit', 'Undo', () => { set(data.original); enhanceBar.remove(); }, 'Bring your draft back'));
	}
	// ----- Built-in "/" commands (media/commands.js) -----
	function runBuiltin(command) {
		const send = (text, plan) => { input.value = text; if (plan !== undefined && plan !== isPlanMode) { isPlanMode = plan; updateModeBadge(); } submit(); };
		clearComposer();
		if (command.name === 'plan') {
			isPlanMode = !isPlanMode;
			updateModeBadge();
		} else if (command.name === 'btw') {
			openSide(ui.replyText ? ui.replyText.slice(0, 600) : 'This conversation');
			const question = sideCard.querySelector('.side-input');
			if (command.arg && question) {
				question.value = command.arg;
				sideCard.querySelector('.side-go')?.click();
			}
		} else if (command.name === 'compact') {
			ui.compacting = true;
			send(window.YanaCommands.COMPACT_PROMPT, true);
		} else if (command.name === 'learn') {
			send(window.YanaCommands.LEARN_PROMPT, true);
		} else if (command.name === 'grill-me') {
			if (command.arg) send(window.YanaCommands.grillPrompt(command.arg), true);
			else { input.value = '/grill-me '; input.focus(); }
		}
	}

	// After /compact: the summary is the last reply; offer a fresh chat that starts from it.
	function offerCompactHandOver() {
		if (!ui.compacting) return;
		ui.compacting = false;
		const summary = ui.replyText;
		const row = el('div', 'suggest-row');
		row.append(button('compact-chip', 'Continue in a new chat with this summary', () => {
			row.remove();
			vscode.postMessage({ type: 'reset' });
			input.value = window.YanaCommands.carryOver(summary);
			input.focus();
			input.dispatchEvent(new Event('input'));
		}));
		feed.append(row);
	}

	function submit() {
		const command = window.YanaCommands?.parse(input.value);
		if (command && !ui.busy) return runBuiltin(command);
		enhanceBar.remove();
		const payload = collectPayload();
		if (ui.busy) {
			// Đang chạy: có nội dung thì xếp hàng, không có thì là lệnh Dừng. Trước đây Enter ở đây huỷ cả lượt.
			if (payload) enqueuePayload(payload);
			else stopTurn();
			return;
		}
		if (!payload) return;
		sendPayload(payload);
		clearComposer();
	}

	// ----- Prompt queue: logic ở media/prompt-queue.js, ở đây chỉ nối vào DOM và vòng đời của lượt -----
	function enqueuePayload(payload) {
		queueSeq += 1;
		const before = queue.items.length;
		queue = promptQueue.enqueue(queue, { id: `q${Date.now().toString(36)}${queueSeq}`, ...payload });
		if (queue.items.length === before) {
			// Hàng đợi đầy: giữ nguyên nội dung đang gõ để không mất lời nhắc.
			renderQueue(`Queue is full (${promptQueue.MAX_ITEMS}). Wait for it to drain or clear it.`);
			return;
		}
		clearComposer();
		renderQueue();
	}
	function stopTurn() {
		// Bấm Dừng cũng tạm dừng hàng đợi để người dùng tự quyết định có gửi tiếp hay không.
		queue = promptQueue.pause(queue, 'stopped');
		renderQueue();
		vscode.postMessage({ type: 'stop' });
	}
	function sendNextQueued() {
		const item = promptQueue.first(queue);
		if (!item) return;
		queue = promptQueue.dropFirst(queue);
		renderQueue();
		sendPayload(item);
	}
	function resumeQueue() {
		queue = promptQueue.resume(queue);
		renderQueue();
		// Đang rảnh và không có lời xin duyệt treo thì gửi ngay; còn lại sẽ tự gửi khi lượt hiện tại hoàn tất.
		if (!ui.busy && ui.lastEnd !== 'paused') sendNextQueued();
	}
	function onTurnEnded() {
		const action = promptQueue.afterTurn(queue, ui.lastEnd);
		if (action === 'send') {
			sendNextQueued();
		} else if (action === 'pause') {
			queue = promptQueue.pause(queue, ui.lastEnd === 'error' ? 'last turn failed' : 'last turn did not finish');
			renderQueue();
		}
	}
	function queueRow(item, index) {
		const row = el('li', 'queue-row');
		const attached = (item.images?.length || 0) + (item.files?.length || 0);
		row.append(el('span', 'queue-text ellipsis', item.text || '(attachment)'));
		if (attached > 0) row.append(el('span', 'muted mono', `+${attached} file${attached === 1 ? '' : 's'}`));
		const up = button('queue-btn', '↑', () => { queue = promptQueue.move(queue, item.id, -1); renderQueue(); }, 'Move up');
		const down = button('queue-btn', '↓', () => { queue = promptQueue.move(queue, item.id, 1); renderQueue(); }, 'Move down');
		const del = button('queue-btn', '✕', () => { queue = promptQueue.remove(queue, item.id); renderQueue(); }, 'Remove from queue');
		up.disabled = index === 0;
		down.disabled = index === queue.items.length - 1;
		for (const [node, label] of [[up, 'Move up'], [down, 'Move down'], [del, 'Remove from queue']]) node.setAttribute('aria-label', label);
		row.append(up, down, del);
		return row;
	}
	function renderQueue(notice) {
		queueBar.replaceChildren();
		if (queue.items.length === 0) {
			queueBar.style.display = 'none';
			return;
		}
		queueBar.style.display = '';
		const head = el('div', 'queue-head');
		const stateText = queue.paused ? `Paused${queue.note ? ` · ${queue.note}` : ''}` : (notice || 'Sends automatically when the current turn finishes');
		const actions = el('div', 'queue-actions');
		if (queue.paused) actions.append(button('btn-sm mono', 'Resume', resumeQueue, 'Send the next queued message now'));
		actions.append(button('btn-sm mono', 'Clear', () => { queue = promptQueue.clear(); renderQueue(); }, 'Remove every queued message'));
		head.append(el('span', 'queue-title', `Queue (${queue.items.length})`), el('span', 'muted queue-state', stateText), actions);
		const list = el('ol', 'queue-list');
		queue.items.forEach((item, index) => list.append(queueRow(item, index)));
		queueBar.append(head, list);
	}

	input.addEventListener('keydown', event => {
		if (event.key === 'Enter') {
			if (event.isComposing || event.keyCode === 229) return;
			if (!event.shiftKey) {
				event.preventDefault();
				submit();
			}
		}
	});

	function resetFeed() {
		feed.replaceChildren(empty);
		queueMicrotask(() => horizon?.sync());
		approvalDock.replaceChildren();
		usage?.reset();
		ui.trace = ui.reply = ui.approval = ui.pendingCall = null;
		ui.replyText = '';
		ui.tokens = { input: 0, output: 0 };
		footerTokens.textContent = '0 in · 0 out';
	}
	function append(node) {
		if (empty.isConnected) empty.remove();
		feed.append(node);
		feed.scrollTop = feed.scrollHeight;
	}

	function renderState(state) {
		const wasBusy = ui.busy;
		ui.busy = state.busy;
		ui.fx = state.fx || {};
		if (ui.fx.accent && ui.fx.accent !== 'follow') document.documentElement.setAttribute('data-ag-cs-accent', ui.fx.accent);
		else document.documentElement.removeAttribute('data-ag-cs-accent');
		showMode(Boolean(state.chatMode));
		window.YanaI18n?.set(state.language);
		ui.suggestions = Boolean(state.suggestions);
		ui.companion = ui.fx.companion !== false;
		document.body.classList.toggle('fx-no-flow', ui.fx.wordmark === false);
		companion?.mount();
		companion?.busy(Boolean(state.busy));
		// Lượt mới bắt đầu thì quên cách lượt trước kết thúc; nếu lượt này tắt mà không có sự kiện kết thúc, hàng đợi tạm dừng thay vì tự gửi.
		if (!wasBusy && state.busy) ui.lastEnd = null;
		if (state.capabilities) {
			window.YanaAssistants?.updateCapabilities(state.capabilities);
			window.YanaVoice?.updateCapabilities(state.capabilities);
			window.YanaMentions?.updateCapabilities(state.capabilities);
		}
		ui.contextLimit = state.contextLimit || 0;
		ui.provider = state.provider;
				horizon?.sync();
		if (!dictation) micBtn.hidden = languageBtn.hidden = !state.dictation;
		renderMeter();
		versionBadge.textContent = state.runtime.found ? `v${state.runtime.version || '?'}` : '—';
		statusDot.className = state.runtime.found ? 'status-dot ok' : 'status-dot bad';
		statusText.textContent = state.runtime.found ? 'Ready' : 'No runtime';
		statusText.title = state.runtime.found ? `yana-rt at ${state.runtime.path}` : 'Set yana.runtimePath in settings';
		workspaceText.textContent = state.chatMode ? 'no project' : !state.workspace ? 'no folder' : state.trusted ? state.workspace : `${state.workspace} · restricted`;
		workspaceText.className = state.workspace && !state.trusted ? 'ellipsis waiting' : 'ellipsis muted';
		if (state.workspace && !state.trusted) {
			workspaceText.style.cursor = 'pointer';
			workspaceText.title = 'Workspace is in Restricted Mode. Click to Trust Folder (Tin cậy thư mục).';
			workspaceText.onclick = () => vscode.postMessage({ type: 'manageTrust' });
		} else {
			workspaceText.style.cursor = 'default';
			workspaceText.title = workspaceText.textContent;
			workspaceText.onclick = null;
		}
		modelPickerBtn.replaceChildren();
		const rawModel = state.model || 'default';
		const cleanModel = rawModel.includes('/') ? rawModel.split('/').pop() : rawModel;
		const pName = el('span', 'font-semibold model-provider', state.provider || 'ollama');
		const mName = el('span', 'model-tag', cleanModel);
		ui.effortAvailable = Boolean(state.effort);
		ui.effortXhigh = Boolean(state.effortXhigh);
		ui.effortNote = state.effortNote || '';
		showEffort();
		modelPickerBtn.append(pName, el('span', 'sep', '·'), mName, el('span', 'caret', '▾'));
		modelPickerBtn.title = `${state.provider || 'ollama'} · ${rawModel} (Click to change model)`;
		keyBtn.style.display = (state.provider === 'ollama' || !state.provider) ? 'none' : '';
		sendBtn.textContent = state.busy ? '■' : '→';
		sendBtn.className = state.busy ? 'send-btn danger' : 'send-btn primary';
		if (wasBusy && !state.busy) onTurnEnded();
	}

	function renderMeter() {
		usage?.configure(ui.contextLimit, ui.provider);
	}

	function renderIntent(text, at, images, files) {
		for (const waiting of [...approvalDock.children]) feed.append(waiting); // lượt mới: thẻ cũ không che ô nhập
		const card = el('div', 'card intent');
		const head = el('div', 'card-head mono');
		head.append(el('span', 'label', 'OPERATOR INTENT'), el('span', 'muted', at ? new Date(at).toLocaleTimeString() : ''));
		card.append(head);
		if (Array.isArray(images) && images.length > 0) {
			const gallery = el('div', 'intent-images');
			for (const img of images) {
				const thumb = el('img', 'intent-thumb');
				const safeSrc = sanitizeMediaSrc(`data:${img.mimeType};base64,${img.data}`);
				if (safeSrc) {
					thumb.setAttribute('src', safeSrc);
				}
				thumb.alt = 'attachment';
				gallery.append(thumb);
			}
			card.append(gallery);
		}
		if (Array.isArray(files) && files.length > 0) {
			const filesBox = el('div', 'intent-files');
			for (const f of files) {
				const chip = el('div', 'intent-file-chip');
				const cat = getFileCategory(f.name || '');
				const icon = el('span', 'intent-file-icon', cat.icon);
				const name = el('span', 'intent-file-name', f.name || 'File');
				const size = el('span', 'intent-file-size mono', f.size ? formatBytes(f.size) : '');
				chip.append(icon, name, size);
				filesBox.append(chip);
			}
			card.append(filesBox);
		}
		if (text) card.append(el('div', 'intent-text', text));
		append(card);
		ui.trace = null;
		ui.reply = null;
		ui.replyText = '';
	}

	// Câu trả lời hiển thị bằng Markdown an toàn (media/markdown.js). Khi đang stream, vẽ lại tối đa
	// mỗi STREAM_RENDER_MS một lần. Giữ nguyên vùng chọn chuột (selection) của người dùng để không làm
	// mất highlight khi đang copy code lúc model đang gõ.
	const STREAM_RENDER_MS = 120;
	let renderTimer = 0;
	let isUserSelecting = false;
	let renderPending = false;

	function endUserSelection() {
		if (!isUserSelecting) return;
		isUserSelecting = false;
		if (renderPending) {
			renderPending = false;
			renderReply();
		}
	}
	document.addEventListener('mousedown', e => {
		if (ui.reply && ui.reply.contains(e.target)) {
			isUserSelecting = true;
		}
	});
	document.addEventListener('mouseup', endUserSelection);
	// Thả chuột ra ngoài khung webview thì mouseup không bao giờ tới đây. Nếu cờ không được gỡ, mọi câu trả lời
	// sau đó (kể cả của phiên cũ mở lại) bị hoãn vĩnh viễn và khung chat chỉ còn các thẻ lời hỏi.
	document.addEventListener('mouseleave', endUserSelection);
	window.addEventListener('blur', endUserSelection);

	function getSelectionRangeInfo(container) {
		const sel = window.getSelection();
		if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
		const range = sel.getRangeAt(0);
		if (!container || !container.contains(range.commonAncestorContainer)) return null;
		try {
			const preCaretRange = range.cloneRange();
			preCaretRange.selectNodeContents(container);
			preCaretRange.setEnd(range.startContainer, range.startOffset);
			const start = preCaretRange.toString().length;
			const end = start + range.toString().length;
			return { start, end };
		} catch (_) {
			return null;
		}
	}

	function restoreSelectionRangeInfo(container, savedSel) {
		if (!savedSel || savedSel.start === savedSel.end) return;
		const sel = window.getSelection();
		if (!sel) return;
		try {
			let charIndex = 0;
			const range = document.createRange();
			range.setStart(container, 0);
			range.collapse(true);
			const nodeStack = [container];
			let node;
			let foundStart = false;
			let stop = false;

			while (!stop && (node = nodeStack.pop())) {
				if (node.nodeType === Node.TEXT_NODE) {
					const nextCharIndex = charIndex + node.length;
					if (!foundStart && savedSel.start >= charIndex && savedSel.start <= nextCharIndex) {
						range.setStart(node, savedSel.start - charIndex);
						foundStart = true;
					}
					if (foundStart && savedSel.end >= charIndex && savedSel.end <= nextCharIndex) {
						range.setEnd(node, savedSel.end - charIndex);
						stop = true;
					}
					charIndex = nextCharIndex;
				} else {
					let i = node.childNodes.length;
					while (i--) {
						nodeStack.push(node.childNodes[i]);
					}
				}
			}
			if (foundStart) {
				sel.removeAllRanges();
				sel.addRange(range);
			}
		} catch (_) {}
	}

	// force: vẽ lại phiên đã lưu thì luôn vẽ, kể cả khi cờ bôi đen đang bật.
	// Models that think aloud wrap it in <think>...</think>. It is shown apart from the answer, folded when finished,
	// with a button that translates it into the panel language. The answer (copy, speak) never includes it.
	function splitThinking(text) {
		const match = /^\s*<think>([\s\S]*?)(<\/think>|$)/.exec(text);
		if (!match) return { thinking: '', answer: text, open: false };
		return { thinking: match[1].trim(), answer: text.slice(match[0].length).trimStart(), open: !match[2] };
	}
	let thinkSeq = 0;
	function thinkingBlock(thinking, streaming) {
		const details = el('details', 'thinking');
		details.open = streaming || ui.thinkOpen === true;
		details.addEventListener('toggle', () => { if (!streaming) ui.thinkOpen = details.open; });
		details.append(el('summary', 'thinking-title', 'Thinking'));
		details.append(el('div', 'thinking-text', thinking));
		if (!streaming) {
			const translated = el('div', 'thinking-translated');
			const go = button('thinking-translate', 'Translate', () => {
				const id = 'tt' + (++thinkSeq);
				translated.dataset.id = id;
				translated.textContent = 'Translating...';
				vscode.postMessage({ type: 'thinking.translate', id, text: thinking });
			}, 'Translate this into the panel language');
			details.append(go, translated);
		}
		return details;
	}
	function showThinkingTranslation(data) {
		const target = document.querySelector(`.thinking-translated[data-id="${CSS.escape(String(data.id))}"]`);
		if (!target) return;
		target.textContent = data.error || data.text;
		if (data.error) target.append(button('diagnose-btn', 'Diagnose', () => { target.textContent = 'Checking…'; vscode.postMessage({ type: 'thinking.diagnose' }); ui.diagnoseTarget = target; }, 'Check the runtime, the provider and a tiny round trip'));
	}
	function showDiagnosis(data) {
		const target = ui.diagnoseTarget;
		if (!target || !target.isConnected) return;
		target.replaceChildren(...(data.steps || []).map(step => el('div', step.ok ? 'diag-ok' : 'diag-bad', `${step.ok ? '✓' : '✕'} ${step.name}${step.detail ? ': ' + step.detail : ''}`)));
	}

	function renderReply(force) {
		renderTimer = 0;
		if (isUserSelecting && !force) {
			renderPending = true;
			return;
		}
		const block = replyBlock();
		const savedSel = getSelectionRangeInfo(block);
		const parts = splitThinking(ui.replyText);
		block.replaceChildren();
		if (parts.thinking) block.append(thinkingBlock(parts.thinking, parts.open));
		block.append(window.YanaMarkdown.render(parts.answer));
		const actionToolbar = el('div', 'reply-action-bar');
		const textToCopy = parts.answer;
		const copyBtn = button('reply-action-btn mono', 'Copy', () => {
			navigator.clipboard.writeText(textToCopy).then(() => {
				copyBtn.textContent = '✓ Copied';
				copyBtn.classList.add('copied');
				setTimeout(() => {
					copyBtn.textContent = 'Copy';
					copyBtn.classList.remove('copied');
				}, 2000);
			}).catch(() => {
				try {
					const range = document.createRange();
					range.selectNodeContents(block);
					const sel = window.getSelection();
					sel.removeAllRanges();
					sel.addRange(range);
					document.execCommand('copy');
					copyBtn.textContent = '✓ Copied';
					copyBtn.classList.add('copied');
					setTimeout(() => {
						copyBtn.textContent = 'Copy';
						copyBtn.classList.remove('copied');
					}, 2000);
				} catch (_) {}
			});
		}, 'Copy response to clipboard');
		const speakBtn = button('reply-action-btn mono', 'Speak', () => {
			if (speakBtn.textContent === 'Stop') return vscode.postMessage({ type: 'speak.stop' });
			for (const other of document.querySelectorAll('.speak-active')) { other.textContent = 'Speak'; other.classList.remove('speak-active'); }
			speakBtn.textContent = 'Stop';
			speakBtn.classList.add('speak-active');
			vscode.postMessage({ type: 'speak', text: textToCopy, locale: audio.locale, speaker: audio.speaker });
		}, 'Read this response aloud');
		actionToolbar.append(copyBtn, speakBtn);
		block.append(actionToolbar);
		if (savedSel) {
			restoreSelectionRangeInfo(block, savedSel);
		} else {
			feed.scrollTop = feed.scrollHeight;
		}
	}
	function appendReply(text) {
		ui.replyText += text;
		if (!renderTimer) renderTimer = setTimeout(renderReply, STREAM_RENDER_MS);
	}

	const STORED_STATUS_LABELS = {
		done: ['● Done', 'ok'],
		cancelled: ['● Cancelled', 'muted'],
		error: ['● Failed', 'bad'],
	};

	// Phát lại một lượt đã lưu: diễn biến công cụ (lệnh, diff, quyết định duyệt) rồi tới câu trả lời.
	function renderStoredReply(message) {
		const events = Array.isArray(message.events) ? message.events : [];
		for (const event of events) {
			try {
				renderEvent(event);
			} catch (error) {
				console.warn('[yana] cannot replay a stored event', error);
			}
		}
		if (events.length > 0) {
			const [label, cls] = STORED_STATUS_LABELS[message.status] || STORED_STATUS_LABELS.done;
			finishTrace(label, cls);
		}
		if (message.eventsTruncated) append(el('div', 'card muted', 'Only the first events of this turn were kept.'));
		ui.replyText = message.content || '';
		if (ui.replyText) renderReply(true);
		ui.reply = null;
		ui.trace = null;
		ui.replyText = '';
		ui.pendingCall = null; // một lời xin duyệt của phiên cũ không được thành "đang chờ" của phiên này
		ui.approval = null;
	}

	function renderConversation(data) {
		// Hội thoại đổi (chuyển hoặc tạo mới) thì lời nhắc đang xếp hàng không còn thuộc hội thoại này: tạm dừng, không tự gửi nhầm chỗ.
		if (queue.items.length > 0) {
			queue = promptQueue.pause(queue, 'conversation changed');
			renderQueue();
		}
		resetFeed();
		isUserSelecting = false;
		renderPending = false;
		conversationTitle.textContent = data.title || 'New conversation';
		const messages = Array.isArray(data.messages) ? data.messages : [];
		for (const message of messages) {
			if (message.role === 'user') {
				renderIntent(message.content, '');
			} else if (message.role === 'assistant') {
				renderStoredReply(message);
			}
		}
	}

	function traceCard() {
		if (ui.trace) return ui.trace;
		const card = el('div', 'card trace');
		const head = el('div', 'card-head mono');
		const title = el('span', 'running', '● Agent running…');
		const count = el('span', 'trace-count muted');
		head.append(title, count);
		const rows = el('div', 'trace-rows');
		card.append(head, rows);
		// Bấm vào đầu thẻ để gập hoặc mở danh sách bước.
		head.tabIndex = 0;
		head.setAttribute('role', 'button');
		const toggle = () => card.classList.toggle('collapsed');
		head.addEventListener('click', toggle);
		head.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
		append(card);
		ui.trace = { card, title, count, rows, byCall: new Map() };
		return ui.trace;
	}
	function traceRow(callId, icon, text, badge, badgeClass) {
		const trace = traceCard();
		let row = trace.byCall.get(callId);
		if (!row) {
			row = { node: el('div', 'trace-row mono'), icon: el('span', 'trace-icon'), text: el('span', 'trace-text'), badge: el('span', 'chip') };
			row.node.append(row.icon, row.text, row.badge);
			trace.rows.append(row.node);
			if (callId) trace.byCall.set(callId, row);
		}
		row.icon.textContent = icon;
		if (text) {
			row.text.textContent = text;
			const matchPath = text.match(/(?:file|path|edit|in)\s+([a-zA-Z0-9_./\\-]+\.[a-zA-Z0-9]+)/i);
			if (matchPath) {
				row.text.title = `Click to open ${matchPath[1]} in editor`;
				row.text.style.cursor = 'pointer';
				row.text.onclick = () => vscode.postMessage({ type: 'openFile', path: matchPath[1] });
			}
		}
		row.badge.textContent = badge || '';
		row.badge.className = badge ? `chip ${badgeClass}` : 'chip';
		trace.count.textContent = `${trace.rows.childElementCount} step${trace.rows.childElementCount === 1 ? '' : 's'}`;
		feed.scrollTop = feed.scrollHeight;
	}

	function replyBlock() {
		if (!ui.reply) {
			ui.reply = el('div', 'reply');
			append(ui.reply);
		}
		return ui.reply;
	}

	function buildDiffCard(filePath, additions, deletions, lines, label = 'diff') {
		const card = el('div', 'diff-card mono');
		const head = el('div', 'diff-head');
		const fileSpan = el('span', 'diff-file', `${label}: ${filePath}`);
		fileSpan.title = 'Click to open file in editor';
		fileSpan.style.cursor = 'pointer';
		fileSpan.addEventListener('click', () => {
			vscode.postMessage({ type: 'openFile', path: filePath });
		});

		const stats = el('span', 'diff-stats', `+${additions || 0} `);
		stats.append(el('span', 'del', `-${deletions || 0}`));

		const actions = el('div', 'diff-head-actions');
		const openBtn = button('diff-btn-open mono', 'Open', () => {
			vscode.postMessage({ type: 'openFile', path: filePath });
		}, 'Open file in editor');
		const copyDiffBtn = button('diff-btn-copy mono', 'Copy Diff', () => {
			navigator.clipboard.writeText((lines || []).join('\n')).then(() => {
				copyDiffBtn.textContent = '✓ Copied';
				setTimeout(() => copyDiffBtn.textContent = 'Copy Diff', 2000);
			});
		}, 'Copy diff lines');
		const toggleBtn = button('diff-btn-toggle mono', '▾', () => {
			const isHidden = body.style.display === 'none';
			body.style.display = isHidden ? 'block' : 'none';
			toggleBtn.textContent = isHidden ? '▾' : '▸';
		}, 'Toggle diff visibility');
		actions.append(openBtn, copyDiffBtn, toggleBtn);

		head.append(fileSpan, stats, actions);
		card.append(head);

		const body = el('div', 'diff-body');
		(lines || []).forEach(line => {
			let lineCls = 'diff-line-ctx';
			if (line.startsWith('+')) lineCls = 'diff-line-add';
			else if (line.startsWith('-')) lineCls = 'diff-line-del';
			else if (line.startsWith('@@')) lineCls = 'diff-line-hunk';
			body.append(el('div', lineCls, line));
		});
		card.append(body);

		return card;
	}

	function renderDiffCard(filePath, additions, deletions, lines) {
		append(buildDiffCard(filePath, additions, deletions, lines));
	}

	// Điều người dùng sắp duyệt khi model xin ghi file: file nào, loại gì, những dòng nào đổi (do yana-rt gửi kèm
	// sự kiện xin duyệt). Chỉ hiển thị; việc ghi vẫn do yana-rt làm sau khi người dùng bấm Approve.
	function approvalPreview(preview) {
		const box = el('div', 'approval-preview');
		if (preview.error) {
			box.append(el('div', 'bad mono', `This write cannot be applied: ${preview.error}`));
			return box;
		}
		box.append(buildDiffCard(preview.path, preview.additions, preview.deletions, preview.lines, preview.kind));
		if (preview.truncated) box.append(el('div', 'muted', 'Only the first lines of a larger change are shown.'));
		return box;
	}

	function renderApproval(event) {
		const card = el('div', 'card approval');
		const head = el('div', 'approval-head');
		head.append(el('div', 'approval-title mono', 'Approval needed'));

		// 30-minute countdown expiration timer
		let remainingSec = 30 * 60;
		if (event.expires_at) {
			const expTime = new Date(event.expires_at).getTime();
			const now = Date.now();
			if (!isNaN(expTime) && expTime > now) {
				remainingSec = Math.floor((expTime - now) / 1000);
			}
		}
		const timerBadge = el('span', 'approval-timer mono');
		let intervalId = 0;
		function updateTimer() {
			if (remainingSec <= 0) {
				timerBadge.textContent = 'Expired (30m)';
				timerBadge.className = 'approval-timer expired mono';
				approveBtn.disabled = true;
				denyBtn.disabled = true;
				if (intervalId) clearInterval(intervalId);
				return;
			}
			const m = Math.floor(remainingSec / 60);
			const s = remainingSec % 60;
			timerBadge.textContent = `⏱ ${m}:${s < 10 ? '0' : ''}${s}`;
			remainingSec--;
		}
		updateTimer();
		intervalId = setInterval(updateTimer, 1000);
		head.append(timerBadge);
		card.append(head);

		const body = el('div', 'approval-body');
		body.append(el('span', '', 'Yana wants to use '), el('code', 'cap', event.capability || ui.pendingCall?.tool || '?'));
		card.append(body);
		const summary = ui.pendingCall?.summary;
		if (summary) card.append(el('pre', 'approval-summary mono', summary));
		if (ui.pendingCall?.preview) card.append(approvalPreview(ui.pendingCall.preview));
		if (event.reason) card.append(el('div', 'muted', event.reason));
		const actions = el('div', 'approval-actions');
		const decide = decision => {
			if (intervalId) clearInterval(intervalId);
			timerBadge.remove();
			const statusSpan = el('span', decision ? 'ok mono' : 'bad mono', decision ? 'Approved' : 'Denied');
			actions.replaceChildren(statusSpan);
			if (decision) {
				const undoBtn = button('btn-sm mono', 'Undo', () => {}, 'Undo is not available yet (requires yana-rt backup restore API)');
				undoBtn.disabled = true;
				actions.append(undoBtn);
			}
			ui.reply = null;
			ui.replyText = '';
			vscode.postMessage({ type: 'decide', approvalId: event.approval_id, decision });
			append(card); // đã quyết thì thẻ trở về dòng chảy hội thoại
		};
		const approveBtn = button('approve mono', 'Approve', () => decide(true));
		const denyBtn = button('deny mono', 'Deny', () => decide(false));
		actions.append(approveBtn, denyBtn);
		card.append(actions);
		approvalDock.append(card);
	}

	function finishTrace(label, cls) {
		if (!ui.trace) return;
		ui.trace.title.textContent = label;
		ui.trace.title.className = cls;
		// Chạy xong suôn sẻ thì gập lại; có bước bị từ chối hoặc lỗi thì để mở cho thấy.
		if (cls === 'ok' && !ui.trace.rows.querySelector('.chip.bad')) ui.trace.card.classList.add('collapsed');
	}

	function renderEvent(event) {
		if (event.type === 'text_delta') {
			usage?.textDelta();
			appendReply(event.text || '');
		} else if (event.type === 'metrics') {
			ui.tokens.input += event.input_tokens || 0;
			ui.tokens.output += event.output_tokens || 0;
			footerTokens.textContent = `${ui.tokens.input} in · ${ui.tokens.output} out`;
			usage?.metrics(event);
		} else if (event.type === 'runtime_event') {
			renderRuntimeEvent(event);
		} else if (event.type === 'authority_denied') {
			traceRow('', '✕', `${event.authority}: ${event.reason}`, 'DENY', 'bad');
		} else if (event.type === 'awaiting_approval') {
			ui.lastEnd = 'paused';
			finishTrace('● Paused — waiting for approval', 'waiting');
			renderApproval(event);
		} else if (event.type === 'completed') {
			ui.lastEnd = 'completed';
			if (ui.turnMode === 'plan' && !ui.compacting) offerPlanRun();
			offerCompactHandOver();
			askForSuggestions();
			finishTrace('● Done', 'ok');
			if (renderPending) { renderPending = false; renderReply(); }
			if (!ui.replyText && event.message) appendReply(event.message);
		} else if (event.type === 'cancelled') {
			ui.lastEnd = 'cancelled';
			finishTrace('● Cancelled', 'muted');
			if (renderPending) { renderPending = false; renderReply(); }
		} else if (event.type === 'error') {
			ui.lastEnd = 'error';
			finishTrace('● Failed', 'bad');
			const msg = event.message || 'Runtime error';
			const errCard = el('div', 'card error mono');
			const msgDiv = el('div', 'error-text', msg);
			errCard.append(msgDiv);
			if (/restricted mode|trust it|trust this folder/i.test(msg)) {
				const actionRow = el('div', 'restricted-actions');
				const trustBtn = button('btn-trust primary mono', 'Trust Workspace', () => {
					vscode.postMessage({ type: 'manageTrust' });
				}, 'Open Workspace Trust dialog to allow running commands and editing files');
				actionRow.append(trustBtn);
				errCard.append(actionRow);
			}
			append(errCard);
		}
	}

	function renderRuntimeEvent(event) {
		switch (event.kind) {
			case 'tool_requested': traceRow(event.call_id, '○', `${event.tool}: ${event.summary || ''}`, 'CHECK', 'muted'); break;
			case 'tool_approved': traceRow(event.call_id, '✓', '', 'ALLOW', 'ok'); break;
			case 'tool_started': traceRow(event.call_id, '◌', '', 'RUNNING', 'info'); break;
			case 'tool_completed':
				traceRow(event.call_id, event.ok ? '✓' : '✕', event.summary || '', event.denied ? 'DENY' : event.ok ? 'OK' : 'FAIL', event.ok ? 'ok' : 'bad');
				if (event.diff) {
					renderDiffCard(event.file || event.summary || 'modified file', event.additions || 0, event.deletions || 0, event.diff);
				}
				break;
			case 'tool_denied': traceRow(event.call_id, '✕', event.reason || '', 'DENY', 'bad'); break;
			case 'human_approval_required':
				ui.pendingCall = { tool: event.tool, summary: event.summary, preview: event.preview };
				traceRow(event.call_id, '!', `${event.tool}: ${event.summary || ''}`, 'APPROVAL', 'warn');
				break;
			case 'proposed_diff':
				renderDiffCard(event.file, event.additions, event.deletions, event.lines);
				break;
			case 'turn_completed': break;
			default: break;
		}
	}

	// Lịch sử hội thoại phủ lên panel; mở bằng nút đồng hồ trên thanh tiêu đề hoặc bấm vào tên hội thoại.
	const historyView = window.yanaHistory ? window.yanaHistory.create({ host: app, post: msg => vscode.postMessage(msg) }) : null;
	conversationTitle.classList.add('clickable');
	conversationTitle.title = 'Current conversation. Click to see all conversations.';
	conversationTitle.addEventListener('click', () => vscode.postMessage({ type: 'history' }));

	window.addEventListener('message', ({ data }) => {
		if (data?.type === 'state') renderState(data);
		else if (data?.type === 'intent') renderIntent(data.text, data.at, data.images, data.files);
		else if (data?.type === 'event') renderEvent(data.event);
		else if (data?.type === 'conversation') { historyView?.close(); renderConversation(data); }
		else if (data?.type === 'history') { renderRecent(data.items); historyView?.update(data.items, data.open === true); }
		else if (data?.type === 'thinking.translated') { showThinkingTranslation(data); }
		else if (data?.type === 'thinking.diagnosed') { showDiagnosis(data); }
		else if (data?.type === 'enhanced') { applyEnhanced(data); }
		else if (data?.type === 'side.answer') { showAside(data); }
		else if (data?.type === 'suggestions') { showSuggestions(data); }
		else if (data?.type === 'prefill') { input.value = data.text || ''; input.focus(); }
		else if (data?.type === 'attachImage') { attachImageObj(data.image); }
		else if (data?.type === 'attachFile') { attachFileObj(data.file); }
		else if (data?.type === 'insertText') { insertTextAtCursor(data.text); }
		else if (data?.type === 'assistants') { window.YanaAssistants?.setAssistantsData(data.items, data.selectedId); }
		else if (data?.type === 'skills') { window.YanaSlash?.set(data.items); }
		else if (data?.type === 'mentions') { window.YanaMentions?.setSuggestions(data); }
		else if (data?.type === 'voice.state') { window.YanaVoice?.updateVoiceState(data); }
		else if (data?.type === 'voice.transcript') { window.YanaVoice?.handleTranscript(data.text); }
		else if (data?.type === 'checkpoint') { checkpointCards?.render(data); }
		else if (data?.type === 'checkpoint.patch') { checkpointCards?.patched(data); }
		else if (data?.type === 'checkpoint.restored') { checkpointCards?.restored(data); }
		else if (data?.type === 'checkpoint.redone') { checkpointCards?.redone(data); }
		else if (data?.type === 'editProposals') { editManager?.render(data.items); }
		else if (data?.type === 'editResult') { editManager?.status(data); }
	});
	vscode.postMessage({ type: 'ready' });
	vscode.postMessage({ type: 'history.list' });
})();

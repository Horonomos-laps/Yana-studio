// Tab Hình nền trong Yana Settings: chọn cảnh, độ hiện, bộ ký tự, mật độ.
(function () {
	'use strict';
	const tabs = window.YanaSettingsTabs = window.YanaSettingsTabs || {};

	const TEXT = {
		vi: {
			own: 'Ảnh hoặc video của bạn', ownSub: 'PNG, JPEG, WebP hoặc MP4, tối đa 200 MB. Video phát không tiếng.', choose: 'Chọn file…', use: 'Dùng file này', removeFile: 'Bỏ file',
			scenes: 'Cảnh', scenesSub: 'Hình nền động phía sau toàn bộ giao diện.', auto: 'Tự động theo sáng/tối', plain: 'Nguyên bản', plainSub: 'Giao diện gốc một màu, không hình nền.', plainLight: 'Nguyên bản sáng', plainDark: 'Nguyên bản tối',
			search: 'Tìm cảnh', all: 'Tất cả', light: 'Sáng', dark: 'Tối', empty: 'Không có cảnh nào khớp.',
			look: 'Hiển thị', visibility: 'Độ hiện của hình nền', visibilitySub: 'Càng cao càng rõ cảnh, chữ khó đọc hơn.',
			recolor: 'Đổi màu giao diện theo cảnh', recolorSub: 'Thanh bên, nút và viền lấy màu của cảnh.', reactive: 'Phản ứng khi agent chạy', reactiveSub: 'Cảnh nhanh hơn khi Yana đang làm, gợn sóng khi xong.', glyphs: 'Bộ ký tự', density: 'Mật độ lưới', paused: 'Đứng yên', pausedSub: 'Vẽ một khung hình, đỡ tốn pin.',
			speed: 'Tốc độ cảnh', frameRate: 'Số khung hình mỗi giây', frameRateSub: 'Thấp hơn thì đỡ tốn pin', reactiveStrength: 'Mức tăng tốc khi agent chạy', rippleDuration: 'Thời gian gợn sóng', brightness: 'Độ sáng', saturation: 'Độ đậm màu', blur: 'Độ nhòe', renderQuality: 'Độ nét', renderQualitySub: 'Cho màn hình Retina; cao hơn thì tốn máy hơn', fit: 'Cách phủ', fits: { cover: 'Phủ kín', contain: 'Vừa khung', none: 'Giữ nguyên cỡ' }, position: 'Vị trí', positions: { center: 'Giữa', top: 'Trên', bottom: 'Dưới', left: 'Trái', right: 'Phải', 'top left': 'Trên trái', 'top right': 'Trên phải', 'bottom left': 'Dưới trái', 'bottom right': 'Dưới phải' }, motion: 'Chuyển động', pauseOnBattery: 'Dừng khi chạy pin', pauseWhenUnfocused: 'Dừng khi chuyển sang cửa sổ khác', areasTitle: 'Độ hiện từng vùng', areasSub: 'Bật để đặt riêng cho một vùng. Tắt thì vùng đó theo mức chung. Lớp của terminal nằm trên lớp của bảng dưới.', areas: { editor: 'Trình soạn thảo', sideBar: 'Thanh bên', panel: 'Bảng dưới', terminal: 'Terminal', activityBar: 'Thanh biểu tượng', titleBar: 'Thanh tiêu đề', statusBar: 'Thanh trạng thái' }, reset: 'Khôi phục mặc định',
		},
		ko: {
			own: '내 사진 또는 동영상', ownSub: 'PNG, JPEG, WebP, MP4, 최대 200 MB. 동영상은 무음으로 재생됩니다.', choose: '파일 선택…', use: '이 파일 사용', removeFile: '파일 제거',
			scenes: '장면', scenesSub: '전체 화면 뒤에 표시되는 움직이는 배경입니다.', auto: '밝기 테마에 맞춤', plain: '기본', plainSub: '배경 없이 단색의 기본 화면입니다.', plainLight: '기본 밝게', plainDark: '기본 어둡게',
			search: '장면 검색', all: '전체', light: '밝음', dark: '어두움', empty: '일치하는 장면이 없습니다.',
			look: '표시', visibility: '배경 표시 정도', visibilitySub: '높을수록 장면이 선명하고 글자는 읽기 어려워집니다.',
			recolor: '장면에 맞춰 화면 색 바꾸기', recolorSub: '사이드바, 버튼, 테두리가 장면 색을 따릅니다.', reactive: '에이전트 실행에 반응', reactiveSub: 'Yana가 작업 중이면 빨라지고 끝나면 파문이 생깁니다.', glyphs: '문자 세트', density: '격자 밀도', paused: '정지', pausedSub: '정지 화면으로 배터리를 아낍니다.',
			speed: '장면 속도', frameRate: '초당 프레임', frameRateSub: '낮을수록 배터리를 아낍니다', reactiveStrength: '에이전트 실행 시 가속', rippleDuration: '파문 지속 시간', brightness: '밝기', saturation: '채도', blur: '흐림', renderQuality: '선명도', renderQualitySub: '고해상도 화면용, 높을수록 자원을 더 씁니다', fit: '맞춤 방식', fits: { cover: '가득 채우기', contain: '안에 맞추기', none: '원래 크기' }, position: '위치', positions: { center: '가운데', top: '위', bottom: '아래', left: '왼쪽', right: '오른쪽', 'top left': '왼쪽 위', 'top right': '오른쪽 위', 'bottom left': '왼쪽 아래', 'bottom right': '오른쪽 아래' }, motion: '움직임', pauseOnBattery: '배터리 사용 중 정지', pauseWhenUnfocused: '다른 창으로 옮기면 정지', areasTitle: '영역별 표시 정도', areasSub: '켜면 그 영역만 따로 정합니다. 끄면 전체 설정을 따릅니다. 터미널은 패널 위에 겹쳐 그려집니다.', areas: { editor: '편집기', sideBar: '사이드바', panel: '패널', terminal: '터미널', activityBar: '작업 막대', titleBar: '제목 표시줄', statusBar: '상태 표시줄' }, reset: '기본값으로 되돌리기',
		},
		en: {
			own: 'Your picture or video', ownSub: 'PNG, JPEG, WebP or MP4, up to 200 MB. Videos play without sound.', choose: 'Choose a file…', use: 'Use this file', removeFile: 'Remove file',
			scenes: 'Scenes', scenesSub: 'Animated wallpaper behind the whole interface.', auto: 'Follow light or dark theme', plain: 'Original', plainSub: 'The plain original interface, no wallpaper.', plainLight: 'Original light', plainDark: 'Original dark',
			search: 'Search scenes', all: 'All', light: 'Light', dark: 'Dark', empty: 'No scenes match.',
			look: 'Appearance', visibility: 'Wallpaper visibility', visibilitySub: 'Higher shows more of the scene and makes text harder to read.',
			recolor: 'Colour the interface to match', recolorSub: 'Side bar, buttons and borders take the scene colours.', reactive: 'React to agents', reactiveSub: 'The scene speeds up while Yana works and ripples when done.', glyphs: 'Characters', density: 'Grid density', paused: 'Still picture', pausedSub: 'Draw one frame to save battery.',
			speed: 'Scene speed', frameRate: 'Frames per second', frameRateSub: 'Lower saves battery', reactiveStrength: 'Speed-up while agents run', rippleDuration: 'Ripple length', brightness: 'Brightness', saturation: 'Colour strength', blur: 'Blur', renderQuality: 'Sharpness', renderQualitySub: 'For Retina displays; higher uses more power', fit: 'Fit', fits: { cover: 'Cover', contain: 'Fit inside', none: 'Keep size' }, position: 'Position', positions: { center: 'Centre', top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right', 'top left': 'Top left', 'top right': 'Top right', 'bottom left': 'Bottom left', 'bottom right': 'Bottom right' }, motion: 'Motion', pauseOnBattery: 'Stop on battery', pauseWhenUnfocused: 'Stop when another window has focus', areasTitle: 'Visibility per area', areasSub: 'Turn on to set one area by itself. Off follows the general value. The terminal is drawn on top of its panel.', areas: { editor: 'Editor', sideBar: 'Side bar', panel: 'Panel', terminal: 'Terminal', activityBar: 'Activity bar', titleBar: 'Title bar', statusBar: 'Status bar' }, reset: 'Restore defaults',
		},
	};

	const PREVIEW_WIDTH = 160;
	const PREVIEW_HEIGHT = 100;
	// Vẽ vài ô mỗi khung hình để trang không đứng khi có 50 cảnh.
	const PREVIEWS_PER_FRAME = 6;
	let previewFrame = 0;

	function drawPreviews(grid, entries) {
		cancelAnimationFrame(previewFrame);
		let next = 0;
		const step = () => {
			const canvases = grid.querySelectorAll('canvas');
			for (let count = 0; count < PREVIEWS_PER_FRAME && next < entries.length && next < canvases.length; count++, next++) {
				window.drawAsciiScene(canvases[next].getContext('2d'), PREVIEW_WIDTH, PREVIEW_HEIGHT, entries[next], 4, 1, null, {});
			}
			if (next < entries.length) previewFrame = requestAnimationFrame(step);
		};
		previewFrame = requestAnimationFrame(step);
	}

	const tr = key => (TEXT[window.YanaUI.currentLang] || TEXT.en)[key];
	let query = '';
	let filter = 'all';

	function save(key, value) {
		window.YanaUI.request('setWallpaper', { key, value }).then(() => window.YanaUI.load('wallpaper'));
	}

	function row(title, detail, control) {
		const { el } = window.YanaUI;
		const node = el('div', 'item');
		const text = el('div');
		text.append(el('div', '', title));
		if (detail) text.append(el('div', 'muted', detail));
		node.append(text, control);
		return node;
	}

	function select(options, value, onChange) {
		const { el } = window.YanaUI;
		const node = el('select', 'wallpaper-select');
		for (const option of options) {
			const item = el('option', '', option);
			item.value = option;
			node.append(item);
		}
		node.value = value;
		node.addEventListener('change', () => onChange(node.value));
		return node;
	}

	function tile(entry, active) {
		const { el } = window.YanaUI;
		const node = el('button', `wallpaper-tile ${active ? 'active' : ''}`.trim());
		node.type = 'button';
		node.setAttribute('aria-pressed', String(active));
		const preview = el('canvas', 'wallpaper-preview');
		preview.width = PREVIEW_WIDTH;
		preview.height = PREVIEW_HEIGHT;
		preview.setAttribute('aria-hidden', 'true');
		node.append(preview, el('span', '', entry.name));
		node.addEventListener('click', () => save('theme', entry.id));
		return node;
	}

	function plainCard(data) {
		const { el, card, request, load } = window.YanaUI;
		const node = card(tr('plain'), tr('plainSub'));
		const grid = el('div', 'wallpaper-grid');
		for (const [variant, label] of [['light', tr('plainLight')], ['dark', tr('plainDark')]]) {
			const active = data.theme === 'off' && data.colorTheme === data.plainThemes[variant];
			const choice = el('button', `wallpaper-tile ${active ? 'active' : ''}`.trim());
			choice.type = 'button';
			choice.setAttribute('aria-pressed', String(active));
			choice.append(el('span', `wallpaper-swatch wallpaper-plain-${variant}`), el('span', '', label));
			choice.addEventListener('click', () => request('setPlainWallpaper', { variant }).then(() => load('wallpaper')));
			grid.append(choice);
		}
		node.append(grid);
		return node;
	}

	// Đường dẫn do hộp thoại của máy chọn; trang này chỉ gửi yêu cầu và hiện tên file.
	function ownCard(data) {
		const { el, button, card, request, load } = window.YanaUI;
		const node = card(tr('own'), tr('ownSub'));
		const run = (command) => request(command, {}).then(() => load('wallpaper'));
		const actions = el('div', 'row');
		actions.append(button(tr('choose'), data.theme === 'custom' ? '' : 'primary', () => run('pickWallpaperFile')));
		if (data.fileName) {
			node.append(el('div', 'muted', data.fileName));
			if (data.theme !== 'custom') actions.append(button(tr('use'), 'primary', () => save('theme', 'custom')));
			actions.append(button(tr('removeFile'), 'danger', () => run('clearWallpaperFile')));
			const { choice } = controls(data);
			node.append(list(choice('fit', '', tr('fits')), choice('position', '', tr('positions'))));
		}
		node.append(actions);
		return node;
	}

	function scenesCard(data) {
		const { el, button, card } = window.YanaUI;
		const node = card(tr('scenes'), tr('scenesSub'));
		const grid = el('div', 'wallpaper-grid');
		const draw = () => {
			const shown = data.wallpapers.filter(entry => (filter === 'all' || (filter === 'light') === entry.light)
				&& entry.name.toLowerCase().includes(query.toLowerCase()));
			grid.replaceChildren(...(shown.length ? shown.map(entry => tile(entry, entry.id === data.theme)) : [el('div', 'muted', tr('empty'))]));
			drawPreviews(grid, shown);
		};
		const modes = el('div', 'row');
		modes.append(button(tr('auto'), data.theme === 'auto' ? 'primary' : '', () => save('theme', 'auto')));
		const search = el('input', 'wallpaper-search');
		search.type = 'search';
		search.placeholder = tr('search');
		search.setAttribute('aria-label', tr('search'));
		search.value = query;
		search.addEventListener('input', () => { query = search.value; draw(); });
		const kinds = select(['all', 'light', 'dark'], filter, value => { filter = value; draw(); });
		for (const option of kinds.options) option.textContent = tr(option.value);
		const tools = el('div', 'row');
		tools.append(search, kinds);
		draw();
		node.append(modes, tools, grid);
		return node;
	}

	function slider(label, { min, max, step, unit }, value, onSave) {
		const { el } = window.YanaUI;
		const box = el('div', 'fx-range');
		const range = el('input');
		Object.assign(range, { type: 'range', min, max, step });
		range.value = String(value);
		range.setAttribute('aria-label', label);
		const shown = el('output', 'muted', `${value}${unit}`);
		range.addEventListener('input', () => { shown.textContent = `${range.value}${unit}`; });
		range.addEventListener('change', () => onSave(Number(range.value)));
		box.append(range, shown);
		return box;
	}

	function list(...rows) {
		const node = window.YanaUI.el('div', 'list');
		node.append(...rows);
		return node;
	}

	// Rows of the cards below, all bound to one yana.wallpaper.* key.
	function controls(data) {
		const { toggle } = window.YanaUI;
		return {
			number: (key, detail) => row(tr(key), detail, slider(tr(key), data.numbers[key], data[key], value => save(key, value))),
			onOff: (key, detail) => row(tr(key), detail, toggle(data[key], value => save(key, value))),
			choice: (key, detail, names) => {
				const node = select(data.choices[key], data[key], value => save(key, data.choices[key].find(option => String(option) === value)));
				if (names) for (const option of node.options) option.textContent = names[option.value];
				node.setAttribute('aria-label', tr(key));
				return row(tr(key), detail, node);
			},
		};
	}

	function lookCard(data) {
		const { card, button, request, load } = window.YanaUI;
		const { number, onOff } = controls(data);
		const reset = button(tr('reset'), '', () => request('resetWallpaper', {}).then(() => load('wallpaper')));
		const node = card(tr('look'), '', reset);
		node.append(list(
			number('visibility', tr('visibilitySub')), number('brightness'), number('saturation'), number('blur'),
			onOff('recolor', tr('recolorSub')),
			row(tr('glyphs'), '', select(data.glyphOptions, data.glyphs, value => save('glyphs', value))),
			row(tr('density'), '', select(data.densityOptions, data.density, value => save('density', value))),
			controls(data).choice('renderQuality', tr('renderQualitySub')),
		));
		return node;
	}

	function motionCard(data) {
		const { number, onOff, choice } = controls(data);
		const node = window.YanaUI.card(tr('motion'));
		node.append(list(
			onOff('paused', tr('pausedSub')), number('speed'), choice('frameRate', tr('frameRateSub')),
			onOff('reactive', tr('reactiveSub')), number('reactiveStrength'), number('rippleDuration'),
			onOff('pauseOnBattery'), onOff('pauseWhenUnfocused'),
		));
		return node;
	}

	function areasCard(data) {
		const { el, card, toggle } = window.YanaUI;
		const node = card(tr('areasTitle'), tr('areasSub'));
		const set = (area, value) => {
			const { [area]: _old, ...rest } = data.areas;
			save('areas', value === undefined ? rest : { ...rest, [area]: value });
		};
		node.append(list(...data.areaNames.map(area => {
			const own = data.areas[area];
			const label = tr('areas')[area];
			const box = el('div', 'fx-range');
			if (own !== undefined) box.append(slider(label, { min: 0, max: data.maxAreaVisibility, step: 5, unit: '%' }, own, value => set(area, value)));
			const control = toggle(own !== undefined, on => set(area, on ? data.visibility : undefined));
			control.querySelector('input').setAttribute('aria-label', label);
			box.append(control);
			return row(label, '', box);
		})));
		return node;
	}

	tabs.wallpaper = data => [plainCard(data), ownCard(data), lookCard(data), motionCard(data), areasCard(data), scenesCard(data)];
})();

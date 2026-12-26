// SPDX-License-Identifier: GPL-3.0-only
// The Effects cards in Yana Settings > Appearance: presets, one card per effect, live preview while a slider moves.
(function () {
	'use strict';
	const TEXT = {
		vi: {
			title: 'Hiệu ứng', sub: 'Nền động và các hiệu ứng ở màn chat trống. Kéo thanh trượt để xem thử ngay trên trang này.', minimal: 'Tối giản', balanced: 'Cân bằng', shimmer: 'Lung linh', resetAll: 'Khôi phục tất cả', reset: 'Mặc định', show: 'Bật',
			saver: 'Chế độ Tiết kiệm', saverSub: 'Tắt tất cả hiệu ứng chuyển động cùng lúc', autoSaver: 'Tự động tiết kiệm', autoSaverSub: 'Tắt hiệu ứng khi chạy pin, giảm khung hình khi máy bị giật', motion: 'Chuyển động', full: 'Đầy đủ', calm: 'Êm', off: 'Tắt', frameRate: 'Số khung hình mỗi giây',
			accent: 'Màu thanh mức suy luận', cobalt: 'Xanh Yana', amber: 'Hổ phách', mono: 'Xám', iris: 'Tím', follow: 'Theo model', color: 'Màu tự chọn', colorSub: 'Dùng cho chữ Yana và viền khi chọn bảng màu "Tự chọn"',
			glow: 'Quầng sáng đáy', glowBrightness: 'Độ sáng', glowHeight: 'Chiều cao', glowHue: 'Xoay màu', speed: 'Tốc độ',
			characters: 'Nền ma trận ký tự', characterOpacity: 'Độ rõ', characterSize: 'Cỡ ký tự',
			ripples: 'Gợn sóng khi rê chuột', rippleSize: 'Độ lớn', rippleStrength: 'Độ mạnh', needsCharacters: 'Cần bật nền ký tự',
			wordmark: 'Chữ Yana đổi màu', palette: 'Bảng màu', rainbow: 'Cầu vồng', accentPalette: 'Theo màu nhấn', custom: 'Tự chọn',
			rim: 'Viền lăng kính ô nhập', rimWidth: 'Độ dày', rimAlways: 'Luôn hiện', rimAlwaysSub: 'Tắt thì chỉ hiện khi đang gõ',
			companion: 'Bạn đồng hành', species: 'Con vật', rabbit: 'Thỏ', crab: 'Cua', cat: 'Mèo', companionSize: 'Kích thước', side: 'Vị trí', left: 'Trái', center: 'Giữa', right: 'Phải', energy: 'Độ hoạt bát', quiet: 'Trầm', normal: 'Vừa', lively: 'Hoạt bát',
		},
		ko: {
			title: '효과', sub: '빈 채팅 화면의 배경과 효과입니다. 슬라이더를 움직이면 이 페이지에서 바로 미리 볼 수 있습니다.', minimal: '최소', balanced: '균형', shimmer: '화려하게', resetAll: '모두 초기화', reset: '기본값', show: '사용',
			saver: '절전 모드', saverSub: '모든 움직이는 효과를 한 번에 끕니다', autoSaver: '자동 절전', autoSaverSub: '배터리 사용 중에는 효과를 끄고, 느려지면 프레임을 줄입니다', motion: '움직임', full: '전체', calm: '차분하게', off: '끔', frameRate: '초당 프레임',
			accent: '추론 수준 슬라이더 색', cobalt: 'Yana 파랑', amber: '호박색', mono: '회색', iris: '보라', follow: '모델에 맞춤', color: '직접 고른 색', colorSub: '색상표를 "직접 선택"으로 했을 때 Yana 글자와 테두리에 쓰입니다',
			glow: '아래쪽 빛', glowBrightness: '밝기', glowHeight: '높이', glowHue: '색조 회전', speed: '속도',
			characters: '문자 배경', characterOpacity: '선명도', characterSize: '글자 크기',
			ripples: '포인터 물결', rippleSize: '크기', rippleStrength: '세기', needsCharacters: '문자 배경을 켜야 합니다',
			wordmark: '색이 흐르는 Yana 글자', palette: '색상표', rainbow: '무지개', accentPalette: '강조색', custom: '직접 선택',
			rim: '입력창 프리즘 테두리', rimWidth: '두께', rimAlways: '항상 표시', rimAlwaysSub: '끄면 입력할 때만 표시됩니다',
			companion: '동반자', species: '동물', rabbit: '토끼', crab: '게', cat: '고양이', companionSize: '크기', side: '위치', left: '왼쪽', center: '가운데', right: '오른쪽', energy: '활발함', quiet: '조용히', normal: '보통', lively: '활발하게',
		},
		en: {
			title: 'Effects', sub: 'Background and effects on the empty chat. Move a slider to preview it on this page.', minimal: 'Minimal', balanced: 'Balanced', shimmer: 'Shimmer', resetAll: 'Restore everything', reset: 'Defaults', show: 'On',
			saver: 'Saver mode', saverSub: 'Turn off every moving effect at once', autoSaver: 'Automatic saver', autoSaverSub: 'Effects off on battery, fewer frames when the computer struggles', motion: 'Motion', full: 'Full', calm: 'Calm', off: 'Off', frameRate: 'Frames per second',
			accent: 'Effort slider colour', cobalt: 'Yana blue', amber: 'Amber', mono: 'Grey', iris: 'Purple', follow: 'Follow the model', color: 'Your colour', colorSub: 'Used by the Yana wordmark and the rim when their palette is "Custom"',
			glow: 'Glow at the bottom', glowBrightness: 'Brightness', glowHeight: 'Height', glowHue: 'Turn the colour', speed: 'Speed',
			characters: 'Character field', characterOpacity: 'Strength', characterSize: 'Character size',
			ripples: 'Pointer ripples', rippleSize: 'Size', rippleStrength: 'Strength', needsCharacters: 'Needs the character field',
			wordmark: 'Flowing Yana wordmark', palette: 'Palette', rainbow: 'Rainbow', accentPalette: 'Accent colour', custom: 'Custom',
			rim: 'Prism rim on the chat box', rimWidth: 'Thickness', rimAlways: 'Always visible', rimAlwaysSub: 'Off: only while you type',
			companion: 'Companion', species: 'Animal', rabbit: 'Rabbit', crab: 'Crab', cat: 'Cat', companionSize: 'Size', side: 'Place', left: 'Left', center: 'Centre', right: 'Right', energy: 'Liveliness', quiet: 'Quiet', normal: 'Normal', lively: 'Lively',
		},
	};
	const tr = key => (TEXT[window.YanaUI.currentLang] || TEXT.en)[key] || key;
	const GLOW_PERCENT = { low: 50, normal: 100, high: 140 }; // what the older three-step setting meant
	const MOTION_FPS = { full: 24, calm: 12, off: 24 };

	function cards(data) {
		const { el, card, button, toggle, request } = window.YanaUI;
		const fx = data.fx || {};
		const limits = data.effectLimits;
		const save = (key, value) => request('updateSetting', { section: 'yana', key, value });
		const row = (title, detail, control) => {
			const node = el('div', 'item');
			const text = el('div');
			text.append(el('div', '', title));
			if (detail) text.append(el('div', 'muted', detail));
			node.append(text, control);
			return node;
		};
		const onOff = (label, detail, key, value) => {
			const control = toggle(value, next => save(key, next));
			control.querySelector('input').setAttribute('aria-label', label);
			return row(label, detail, control);
		};
		const pick = (label, key, value, ids, text = tr) => {
			const node = el('select');
			node.setAttribute('aria-label', label);
			for (const id of ids) {
				const option = el('option', '', text(id));
				option.value = id;
				option.selected = id === value;
				node.append(option);
			}
			node.addEventListener('change', () => save(key, node.value));
			return row(label, '', node);
		};
		const slide = (label, name, shown = fx[name]) => {
			const { min, max, step, unit } = limits[name];
			const box = el('div', 'fx-range');
			const input = el('input');
			const value = el('output', 'muted', `${shown}${unit}`);
			Object.assign(input, { type: 'range', min, max, step });
			input.value = String(shown);
			input.setAttribute('aria-label', label);
			// Moving previews on this page; letting go saves.
			input.addEventListener('input', () => {
				value.textContent = `${input.value}${unit}`;
				window.YanaUI.previewEffects({ [name]: Number(input.value) });
			});
			input.addEventListener('change', () => save(`effects.${name}`, Number(input.value)));
			box.append(input, value);
			return row(label, '', box);
		};
		const group = (id, rows) => {
			const node = card(tr(id), '', button(tr('reset'), '', () => request('resetEffects', { group: id })));
			const list = el('div', 'list');
			list.append(...rows);
			node.append(list);
			return node;
		};
		const palette = (key, value) => pick(tr('palette'), key, value, ['rainbow', 'accent', 'custom'], id => tr(id === 'accent' ? 'accentPalette' : id));

		const color = el('input');
		color.type = 'color';
		color.value = fx.color;
		color.setAttribute('aria-label', tr('color'));
		color.addEventListener('input', () => window.YanaUI.previewEffects({ color: color.value }));
		color.addEventListener('change', () => save('effects.color', color.value));

		const general = card(tr('title'), tr('sub'));
		const presets = el('div', 'row');
		for (const name of ['minimal', 'balanced', 'shimmer']) presets.append(button(tr(name), '', () => request('applyEffectsPreset', { name })));
		presets.append(button(tr('resetAll'), 'danger', () => request('resetEffects', { group: 'all' })));
		const list = el('div', 'list');
		list.append(
			onOff(tr('saver'), tr('saverSub'), 'effects.saver', fx.saver),
			onOff(tr('autoSaver'), tr('autoSaverSub'), 'effects.autoSaver', fx.autoSaver),
			pick(tr('motion'), 'effects.motion', fx.motion, ['full', 'calm', 'off']),
			slide(tr('frameRate'), 'frameRate', fx.frameRate ?? MOTION_FPS[fx.motion]),
			pick(tr('accent'), 'effects.accent', fx.accent, ['cobalt', 'amber', 'mono', 'iris', 'follow']),
			row(tr('color'), tr('colorSub'), color),
		);
		general.append(presets, list);

		return [
			general,
			group('glow', [
				onOff(tr('show'), '', 'effects.glow', fx.glow),
				slide(tr('glowBrightness'), 'glowBrightness', fx.glowBrightness ?? GLOW_PERCENT[fx.glowStrength]),
				slide(tr('glowHeight'), 'glowHeight'), slide(tr('glowHue'), 'glowHue'), slide(tr('speed'), 'glowSpeed'),
			]),
			group('characters', [
				onOff(tr('show'), '', 'effects.characters', fx.characters),
				slide(tr('characterOpacity'), 'characterOpacity'), slide(tr('characterSize'), 'characterSize'), slide(tr('speed'), 'characterSpeed'),
			]),
			group('ripples', [
				onOff(tr('show'), tr('needsCharacters'), 'effects.ripples', fx.ripples),
				slide(tr('rippleSize'), 'rippleSize'), slide(tr('rippleStrength'), 'rippleStrength'), slide(tr('speed'), 'rippleSpeed'),
			]),
			group('wordmark', [
				onOff(tr('show'), '', 'effects.wordmark', fx.wordmark),
				slide(tr('speed'), 'wordmarkSpeed'), palette('effects.wordmarkPalette', fx.wordmarkPalette),
			]),
			group('rim', [
				onOff(tr('show'), '', 'effects.rim', fx.rim),
				onOff(tr('rimAlways'), tr('rimAlwaysSub'), 'effects.rimAlways', fx.rimAlways),
				slide(tr('rimWidth'), 'rimWidth'), slide(tr('speed'), 'rimSpeed'), palette('effects.rimPalette', fx.rimPalette),
			]),
			group('companion', [
				onOff(tr('show'), '', 'companion', fx.companion),
				pick(tr('species'), 'companion.species', fx.companionSpecies, ['rabbit', 'crab', 'cat']),
				slide(tr('companionSize'), 'companionSize'),
				pick(tr('side'), 'effects.companionSide', fx.companionSide, ['left', 'center', 'right']),
				pick(tr('energy'), 'effects.companionEnergy', fx.companionEnergy, ['quiet', 'normal', 'lively']),
			]),
		];
	}

	window.YanaEffectsCards = { cards };
}());

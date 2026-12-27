/*---------------------------------------------------------------------------------------------
 *  Yana Studio. MIT License.
 *--------------------------------------------------------------------------------------------*/

// Yana Studio: hình nền động phía sau toàn bộ workbench. Canvas nằm dưới lưới giao diện,
// CSS làm các phần trong suốt một phần để chữ vẫn đọc được.

import './media/yanaWallpaper.css';
import { getWindow } from '../../../../base/browser/dom.js';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { CommandsRegistry, ICommandService } from '../../../../platform/commands/common/commands.js';
import { IAccessibilityService } from '../../../../platform/accessibility/common/accessibility.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { isHighContrast } from '../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { IWorkbenchLayoutService } from '../../../services/layout/browser/layoutService.js';
import './actions.js';
import { AUTO, CUSTOM, SECTION } from './configuration.js';
import { areaVeils, DEFAULT_FRAME_RATE, DEFAULT_RENDER_QUALITY, FITS, FRAME_RATES, POSITIONS, readChoice, readNumber, RENDER_QUALITIES, WALLPAPER_AREAS, WALLPAPER_NUMBERS, wallpaperFilter } from './options.js';
import { drawAsciiScene } from './scenes.js';
import { resolveWallpaper, wallpaperColors } from './palette.js';
import { IWallpaperTheme } from './themes.js';
import { WallpaperMedia, wallpaperMediaKind } from './wallpaperMedia.js';

/** Giới hạn bước thời gian để cảnh không nhảy sau khi cửa sổ bị treo. */
const MAX_STEP_SECONDS = 0.1;
/** Cảnh tăng nhịp nhanh khi agent bắt đầu và dịu xuống chậm hơn khi xong, để lượt ngắn không giật. */
const ENERGY_RISE = 1.2;
const ENERGY_FALL = 0.6;
/** Màn hình báo nhịp lệch vài phần nghìn giây; thiếu khoảng này thì 60 khung hình rớt còn 30. */
const FRAME_TOLERANCE_MS = 2;
/** Giá trị lớn hơn là lỗi của bên gọi, không phải số agent thật. */
const MAX_RUNNING_AGENTS = 1000;

/** Phần của Battery Status API mà hình nền dùng; TypeScript không khai báo sẵn. */
interface IBattery extends EventTarget {
	readonly charging: boolean;
}

// Extension yana-agent báo số lượt đang chạy qua lệnh nội bộ này.
let runningAgents = 0;
const onDidChangeAgents = new Emitter<number>();
CommandsRegistry.registerCommand('_yana.wallpaper.agents', (_accessor, count: unknown) => {
	if (typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= MAX_RUNNING_AGENTS) {
		const previous = runningAgents;
		runningAgents = count;
		onDidChangeAgents.fire(previous);
	}
});

// Webview không được đọc trạng thái pin; extension yana-agent hỏi qua lệnh này và nhận thay đổi qua BATTERY_COMMAND.
const BATTERY_COMMAND = '_yana.effects.battery';
let runsOnBattery = false;
CommandsRegistry.registerCommand('_yana.power.onBattery', () => runsOnBattery);

class YanaWallpaper extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.yanaWallpaper';

	private canvas: HTMLCanvasElement | undefined;
	private theme: IWallpaperTheme | undefined;
	private media: WallpaperMedia | undefined;
	/** Đường dẫn đã nạp lỗi, để không thử lại liên tục. */
	private brokenFile = '';
	private frame = 0;
	private lastFrameAt = 0;
	private seconds = 0;
	private energy = 0;
	private pulse = 0;
	private recoloured: string[] = [];
	private focused = true;
	/** Đọc một lần mỗi khi cấu hình đổi, không đọc lại ở từng khung hình. */
	private motion = { speed: 1, strength: 0, ripple: 1, interval: 1000 / DEFAULT_FRAME_RATE, reactive: true, still: false };

	constructor(
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IThemeService private readonly themeService: IThemeService,
		@IAccessibilityService private readonly accessibilityService: IAccessibilityService,
		@IHostService hostService: IHostService,
		@ICommandService private readonly commandService: ICommandService
	) {
		super();
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(SECTION)) {
				this.apply();
			}
		}));
		this._register(themeService.onDidColorThemeChange(() => this.apply()));
		this._register(accessibilityService.onDidChangeReducedMotion(() => this.apply()));
		this._register(layoutService.onDidLayoutMainContainer(() => this.resize()));
		this._register(onDidChangeAgents.event(previous => {
			if (runningAgents < previous && this.isReactive()) {
				this.pulse = 1;
			}
		}));

		this.focused = hostService.hasFocus;
		this._register(hostService.onDidChangeFocus(focused => {
			this.focused = focused;
			if (this.setting('pauseWhenUnfocused') === true) {
				this.schedule();
			}
		}));
		this.watchBattery();

		const targetDocument = layoutService.mainContainer.ownerDocument;
		const onVisibility = () => this.schedule();
		targetDocument.addEventListener('visibilitychange', onVisibility);
		this._register(toDisposable(() => targetDocument.removeEventListener('visibilitychange', onVisibility)));
		this._register(toDisposable(() => this.remove()));
		this.apply();
	}

	private setting<T>(key: string): T | undefined {
		return this.configurationService.getValue<T>(`${SECTION}.${key}`);
	}

	private numeric(key: keyof typeof WALLPAPER_NUMBERS): number {
		return readNumber(this.setting(key), WALLPAPER_NUMBERS[key]);
	}

	private watchBattery(): void {
		const navigator = getWindow(this.layoutService.mainContainer).navigator as Navigator & { getBattery?(): Promise<IBattery> };
		// Máy bàn hoặc trình duyệt không có API này thì coi như luôn cắm điện.
		navigator.getBattery?.().then(battery => {
			if (this._store.isDisposed) {
				return;
			}
			const update = () => {
				if (runsOnBattery === !battery.charging) {
					return;
				}
				runsOnBattery = !battery.charging;
				this.schedule();
				// Extension chưa chạy hoặc không cài thì không có lệnh này; khi chạy nó sẽ tự hỏi lại.
				this.commandService.executeCommand(BATTERY_COMMAND, runsOnBattery).catch(() => undefined);
			};
			battery.addEventListener('chargingchange', update);
			this._register(toDisposable(() => battery.removeEventListener('chargingchange', update)));
			update();
		}, () => undefined);
	}

	private readMotion(): void {
		this.motion = {
			speed: this.numeric('speed'),
			strength: this.numeric('reactiveStrength'),
			ripple: this.numeric('rippleDuration'),
			interval: 1000 / readChoice(this.setting('frameRate'), FRAME_RATES, DEFAULT_FRAME_RATE),
			reactive: this.isReactive(),
			still: this.setting('paused') === true
		};
	}

	private resolveTheme(): IWallpaperTheme | undefined {
		const id = this.configurationService.getValue<string>(`${SECTION}.theme`) ?? AUTO;
		return resolveWallpaper(id, this.themeService.getColorTheme().type);
	}

	private isReactive(): boolean {
		return this.configurationService.getValue<boolean>(`${SECTION}.reactive`) !== false;
	}

	private recolour(theme: IWallpaperTheme | undefined): void {
		const style = this.layoutService.mainContainer.style;
		for (const name of this.recoloured) {
			style.removeProperty(name);
		}
		this.recoloured = [];
		if (!theme || this.configurationService.getValue<boolean>(`${SECTION}.recolor`) === false) {
			return;
		}
		for (const [name, value] of Object.entries(wallpaperColors(theme, this.themeService.getColorTheme().type))) {
			style.setProperty(`--${name}`, value);
			this.recoloured.push(`--${name}`);
		}
	}

	/** File của người dùng khi đang chọn 'custom'; độ tương phản cao thì không có hình nền. */
	private customFile(): string | undefined {
		if (this.configurationService.getValue<string>(`${SECTION}.theme`) !== CUSTOM || isHighContrast(this.themeService.getColorTheme().type)) {
			return undefined;
		}
		const file = this.configurationService.getValue<string>(`${SECTION}.file`);
		return file !== this.brokenFile && wallpaperMediaKind(file) ? file : undefined;
	}

	private apply(): void {
		this.theme = this.resolveTheme();
		this.readMotion();
		const file = this.customFile();
		if (!this.theme && !file) {
			this.remove();
			return;
		}
		const container = this.layoutService.mainContainer;
		this.style(container);
		container.classList.add('yana-wallpaper');
		this.recolour(this.theme);
		if (file) {
			this.removeCanvas();
			if (this.media?.path !== file) {
				this.media?.dispose();
				this.media = new WallpaperMedia(file, wallpaperMediaKind(file)!, container, () => {
					this.brokenFile = file;
					this.apply();
				});
			}
			this.schedule();
			return;
		}
		this.removeMedia();
		if (!this.canvas) {
			this.canvas = container.ownerDocument.createElement('canvas');
			this.canvas.className = 'yana-wallpaper-canvas';
			this.canvas.setAttribute('aria-hidden', 'true');
			container.prepend(this.canvas);
		}
		this.resize();
		this.schedule();
	}

	/** Độ hiện chung và từng vùng, bộ lọc màu, cách đặt ảnh: tất cả đi qua biến CSS. */
	private style(container: HTMLElement): void {
		container.style.setProperty('--yana-wallpaper-veil', `${100 - this.numeric('visibility')}%`);
		const veils = areaVeils(this.setting('areas'));
		for (const area of WALLPAPER_AREAS) {
			const veil = veils[area];
			if (veil === undefined) {
				container.style.removeProperty(`--yana-veil-${area}`);
			} else {
				container.style.setProperty(`--yana-veil-${area}`, `${veil}%`);
			}
		}
		container.style.setProperty('--yana-wallpaper-filter', wallpaperFilter(this.numeric('brightness'), this.numeric('saturation'), this.numeric('blur')) || 'none');
		container.style.setProperty('--yana-wallpaper-fit', readChoice(this.setting('fit'), FITS, 'cover'));
		container.style.setProperty('--yana-wallpaper-position', readChoice(this.setting('position'), POSITIONS, 'center'));
	}

	private resize(): void {
		if (!this.canvas) {
			return;
		}
		const { width, height } = this.layoutService.mainContainerDimension;
		const ratio = Math.min(getWindow(this.canvas).devicePixelRatio || 1, readChoice(this.setting('renderQuality'), RENDER_QUALITIES, DEFAULT_RENDER_QUALITY));
		this.canvas.width = Math.round(width * ratio);
		this.canvas.height = Math.round(height * ratio);
		this.canvas.getContext('2d')?.setTransform(ratio, 0, 0, ratio, 0, 0);
		this.render();
	}

	private render(): void {
		const context = this.canvas?.getContext('2d');
		if (!context || !this.theme) {
			return;
		}
		const { width, height } = this.layoutService.mainContainerDimension;
		// Bộ vẽ mặc định làm mờ phần ba ở giữa. Đặt cột "yên tĩnh" ra ngoài màn hình để cảnh liền khắp
		// giao diện; độ dễ đọc đã do lớp màu mỏng trong CSS lo.
		const noCalmColumn = { l: width * 2, r: width * 2, t: 0 };
		drawAsciiScene(context, width, height, this.theme, this.seconds, 1, noCalmColumn, {
			glyphs: this.configurationService.getValue<string>(`${SECTION}.glyphs`),
			scale: this.configurationService.getValue<string>(`${SECTION}.density`),
			energy: this.energy,
			pulse: this.pulse
		});
	}

	private isStill(): boolean {
		return this.motion.still
			|| (runsOnBattery && this.setting('pauseOnBattery') === true)
			|| (!this.focused && this.setting('pauseWhenUnfocused') === true)
			|| this.accessibilityService.isMotionReduced();
	}

	private schedule(): void {
		this.cancel();
		if (this.media) {
			this.media.setPlaying(!this.media.element.ownerDocument.hidden && !this.isStill());
			return;
		}
		if (!this.canvas || this.canvas.ownerDocument.hidden) {
			return;
		}
		this.render();
		if (this.isStill()) {
			return;
		}
		const targetWindow = getWindow(this.canvas);
		this.lastFrameAt = targetWindow.performance.now();
		const tick = (now: number) => {
			const elapsed = now - this.lastFrameAt;
			if (elapsed >= this.motion.interval - FRAME_TOLERANCE_MS) {
				this.lastFrameAt = now;
				const step = Math.min(elapsed / 1000, MAX_STEP_SECONDS);
				const target = this.motion.reactive && runningAgents > 0 ? 1 : 0;
				this.energy += (target - this.energy) * Math.min(1, step * (target ? ENERGY_RISE : ENERGY_FALL));
				this.pulse = Math.max(0, this.pulse - step / this.motion.ripple);
				this.seconds += step * this.motion.speed * (1 + this.motion.strength * this.energy);
				this.render();
			}
			this.frame = targetWindow.requestAnimationFrame(tick);
		};
		this.frame = targetWindow.requestAnimationFrame(tick);
	}

	private cancel(): void {
		if (this.frame && this.canvas) {
			getWindow(this.canvas).cancelAnimationFrame(this.frame);
		}
		this.frame = 0;
	}

	private removeCanvas(): void {
		this.cancel();
		this.canvas?.remove();
		this.canvas = undefined;
	}

	private removeMedia(): void {
		this.media?.dispose();
		this.media = undefined;
	}

	private remove(): void {
		this.removeCanvas();
		this.removeMedia();
		this.recolour(undefined);
		this.layoutService.mainContainer.classList.remove('yana-wallpaper');
		const style = this.layoutService.mainContainer.style;
		for (const name of ['--yana-wallpaper-veil', '--yana-wallpaper-filter', '--yana-wallpaper-fit', '--yana-wallpaper-position', ...WALLPAPER_AREAS.map(area => `--yana-veil-${area}`)]) {
			style.removeProperty(name);
		}
	}
}

registerWorkbenchContribution2(YanaWallpaper.ID, YanaWallpaper, WorkbenchPhase.AfterRestored);

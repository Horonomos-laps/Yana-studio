/*---------------------------------------------------------------------------------------------
 *  Yana Studio. MIT License.
 *--------------------------------------------------------------------------------------------*/

// Các thông số tinh chỉnh của hình nền: giới hạn, mặc định và cách đọc an toàn. Không đụng DOM để test được.

export interface INumberOption {
	readonly min: number;
	readonly max: number;
	readonly fallback: number;
}

export const WALLPAPER_NUMBERS = {
	visibility: { min: 10, max: 80, fallback: 35 },
	speed: { min: 0.25, max: 3, fallback: 1 },
	reactiveStrength: { min: 0, max: 2, fallback: 0.8 },
	rippleDuration: { min: 0.5, max: 5, fallback: 1.8 },
	brightness: { min: 25, max: 150, fallback: 100 },
	saturation: { min: 0, max: 200, fallback: 100 },
	blur: { min: 0, max: 20, fallback: 0 },
} as const satisfies Record<string, INumberOption>;

export const FRAME_RATES: readonly number[] = [15, 30, 60];
export const DEFAULT_FRAME_RATE = 30;
/** Màn hình Retina không cần vẽ quá 1.5 lần, phần dư chỉ tốn CPU; ai muốn nét hơn thì chọn 2. */
export const RENDER_QUALITIES: readonly number[] = [1, 1.5, 2];
export const DEFAULT_RENDER_QUALITY = 1.5;
export const FITS: readonly string[] = ['cover', 'contain', 'none'];
export const POSITIONS: readonly string[] = ['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'];

/** Vùng giao diện có thể đặt độ hiện riêng. Thứ tự này cũng là thứ tự trong Settings. */
export const WALLPAPER_AREAS = ['editor', 'sideBar', 'panel', 'terminal', 'activityBar', 'titleBar', 'statusBar'] as const;
export type WallpaperArea = typeof WALLPAPER_AREAS[number];
export const MAX_AREA_VISIBILITY = 80;

/** Các khóa mà lệnh đặt lại đưa về mặc định. Giữ lại đường dẫn file để người dùng chọn lại được. */
export const RESET_KEYS: readonly string[] = [
	'theme', 'glyphs', 'density', 'recolor', 'reactive', 'paused', 'frameRate', 'renderQuality', 'fit', 'position',
	'areas', 'pauseOnBattery', 'pauseWhenUnfocused', ...Object.keys(WALLPAPER_NUMBERS)
];

export function readNumber(value: unknown, option: INumberOption): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return option.fallback;
	}
	return Math.min(option.max, Math.max(option.min, value));
}

export function readChoice<T>(value: unknown, allowed: readonly T[], fallback: T): T {
	return allowed.includes(value as T) ? value as T : fallback;
}

/** Bộ lọc CSS cho hình nền, hoặc chuỗi rỗng khi mọi thứ ở mặc định để không tốn một lớp ghép hình. */
export function wallpaperFilter(brightness: number, saturation: number, blur: number): string {
	const parts: string[] = [];
	if (brightness !== 100) {
		parts.push(`brightness(${brightness}%)`);
	}
	if (saturation !== 100) {
		parts.push(`saturate(${saturation}%)`);
	}
	if (blur > 0) {
		parts.push(`blur(${blur}px)`);
	}
	return parts.join(' ');
}

/** Độ đậm lớp màu của từng vùng có đặt riêng, tính bằng phần trăm. Vùng không đặt thì theo mức chung. */
export function areaVeils(value: unknown): Partial<Record<WallpaperArea, number>> {
	const veils: Partial<Record<WallpaperArea, number>> = {};
	if (!value || typeof value !== 'object') {
		return veils;
	}
	for (const area of WALLPAPER_AREAS) {
		const visibility = (value as Record<string, unknown>)[area];
		if (typeof visibility === 'number' && Number.isFinite(visibility)) {
			veils[area] = 100 - Math.min(MAX_AREA_VISIBILITY, Math.max(0, visibility));
		}
	}
	return veils;
}

/** Cảnh kế tiếp trong danh sách, quay vòng; cảnh hiện tại không có trong danh sách thì về cảnh đầu. */
export function nextWallpaper(ids: readonly string[], current: string): string | undefined {
	return ids.length ? ids[(ids.indexOf(current) + 1) % ids.length] : undefined;
}

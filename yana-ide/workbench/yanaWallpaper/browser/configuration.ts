/*---------------------------------------------------------------------------------------------
 *  Yana Studio. MIT License.
 *--------------------------------------------------------------------------------------------*/

// Khai báo các khóa yana.wallpaper.* trong Settings.

import { IJSONSchema } from '../../../../base/common/jsonSchema.js';
import { localize } from '../../../../nls.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { DEFAULT_FRAME_RATE, DEFAULT_RENDER_QUALITY, FITS, FRAME_RATES, INumberOption, MAX_AREA_VISIBILITY, POSITIONS, RENDER_QUALITIES, WALLPAPER_AREAS, WALLPAPER_NUMBERS } from './options.js';
import { WALLPAPER_THEMES } from './themes.js';

export const SECTION = 'yana.wallpaper';
export const AUTO = 'auto';
export const OFF = 'off';
export const CUSTOM = 'custom';

const number = (option: INumberOption, description: string) => ({ type: 'number' as const, minimum: option.min, maximum: option.max, default: option.fallback, description });

const areaProperties: Record<string, IJSONSchema> = {};
for (const area of WALLPAPER_AREAS) {
	areaProperties[area] = { type: 'number', minimum: 0, maximum: MAX_AREA_VISIBILITY };
}

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
	id: 'yanaWallpaper',
	title: localize('yanaWallpaper', "Yana Wallpaper"),
	type: 'object',
	properties: {
		'yana.wallpaper.theme': {
			type: 'string',
			enum: [AUTO, OFF, CUSTOM, ...WALLPAPER_THEMES.map(theme => theme.id)],
			default: AUTO,
			description: localize('yanaWallpaper.theme', "Animated wallpaper. 'auto' follows the light or dark colour theme. 'custom' shows the file in yana.wallpaper.file.")
		},
		'yana.wallpaper.file': {
			type: 'string',
			default: '',
			// Chỉ cấp người dùng: một thư mục dự án không được chọn file trên máy để hiện.
			scope: ConfigurationScope.APPLICATION,
			description: localize('yanaWallpaper.file', "Your own picture (PNG, JPEG, WebP) or video (MP4) for the 'custom' wallpaper.")
		},
		'yana.wallpaper.fit': {
			type: 'string',
			enum: [...FITS],
			default: 'cover',
			description: localize('yanaWallpaper.fit', "How your own picture or video fills the window: cover it, fit inside it, or keep its size.")
		},
		'yana.wallpaper.position': {
			type: 'string',
			enum: [...POSITIONS],
			default: 'center',
			description: localize('yanaWallpaper.position', "Where your own picture or video sits in the window.")
		},
		'yana.wallpaper.visibility': number(WALLPAPER_NUMBERS.visibility, localize('yanaWallpaper.visibility', "How much of the wallpaper shows through the interface, in percent.")),
		'yana.wallpaper.areas': {
			type: 'object',
			default: {},
			properties: areaProperties,
			additionalProperties: false,
			description: localize('yanaWallpaper.areas', "Visibility of the wallpaper for single areas, in percent. 0 hides it there. Areas you leave out follow yana.wallpaper.visibility. The terminal is drawn on top of its panel.")
		},
		'yana.wallpaper.brightness': number(WALLPAPER_NUMBERS.brightness, localize('yanaWallpaper.brightness', "Brightness of the wallpaper, in percent.")),
		'yana.wallpaper.saturation': number(WALLPAPER_NUMBERS.saturation, localize('yanaWallpaper.saturation', "Colour strength of the wallpaper, in percent. 0 is grey.")),
		'yana.wallpaper.blur': number(WALLPAPER_NUMBERS.blur, localize('yanaWallpaper.blur', "Blur of the wallpaper, in pixels.")),
		'yana.wallpaper.glyphs': {
			type: 'string',
			enum: ['ascii', 'braille', 'blocks', 'katakana'],
			default: 'ascii',
			description: localize('yanaWallpaper.glyphs', "Character set used to draw the wallpaper.")
		},
		'yana.wallpaper.density': {
			type: 'string',
			enum: ['fine', 'normal', 'chunky'],
			default: 'normal',
			description: localize('yanaWallpaper.density', "Size of the character grid.")
		},
		'yana.wallpaper.renderQuality': {
			type: 'number',
			enum: [...RENDER_QUALITIES],
			default: DEFAULT_RENDER_QUALITY,
			description: localize('yanaWallpaper.renderQuality', "Highest pixel ratio used to draw scenes on sharp displays. Higher is crisper and uses more power.")
		},
		'yana.wallpaper.speed': number(WALLPAPER_NUMBERS.speed, localize('yanaWallpaper.speed', "Speed of the scene. 1 is normal.")),
		'yana.wallpaper.frameRate': {
			type: 'number',
			enum: [...FRAME_RATES],
			default: DEFAULT_FRAME_RATE,
			description: localize('yanaWallpaper.frameRate', "Frames drawn per second. Lower saves battery.")
		},
		'yana.wallpaper.recolor': {
			type: 'boolean',
			default: true,
			description: localize('yanaWallpaper.recolor', "Colour the interface to match the scene.")
		},
		'yana.wallpaper.reactive': {
			type: 'boolean',
			default: true,
			description: localize('yanaWallpaper.reactive', "Speed up while Yana agents run and ripple when one finishes.")
		},
		'yana.wallpaper.reactiveStrength': number(WALLPAPER_NUMBERS.reactiveStrength, localize('yanaWallpaper.reactiveStrength', "How much faster the scene moves while agents run.")),
		'yana.wallpaper.rippleDuration': number(WALLPAPER_NUMBERS.rippleDuration, localize('yanaWallpaper.rippleDuration', "Length of the ripple when an agent finishes, in seconds.")),
		'yana.wallpaper.paused': {
			type: 'boolean',
			default: false,
			description: localize('yanaWallpaper.paused', "Show the wallpaper as a still picture.")
		},
		'yana.wallpaper.pauseOnBattery': {
			type: 'boolean',
			default: false,
			description: localize('yanaWallpaper.pauseOnBattery', "Stop the motion while the computer runs on battery.")
		},
		'yana.wallpaper.pauseWhenUnfocused': {
			type: 'boolean',
			default: false,
			description: localize('yanaWallpaper.pauseWhenUnfocused', "Stop the motion while another window or app has the focus.")
		}
	}
});

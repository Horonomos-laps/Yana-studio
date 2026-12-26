/*---------------------------------------------------------------------------------------------
 *  Yana Studio. MIT License.
 *--------------------------------------------------------------------------------------------*/

// Lệnh nhanh cho hình nền: cảnh kế tiếp, bật hoặc tắt, đặt lại.

import { localize2 } from '../../../../nls.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { isDark } from '../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { AUTO, OFF, SECTION } from './configuration.js';
import { nextWallpaper, RESET_KEYS } from './options.js';
import { resolveWallpaper } from './palette.js';
import { WALLPAPER_THEMES } from './themes.js';

const LAST_THEME_KEY = 'yana.wallpaper.lastTheme';
const category = localize2('yana', "Yana");

registerAction2(class extends Action2 {
	constructor() {
		super({ id: 'yana.wallpaper.next', title: localize2('yanaWallpaper.next', "Next Wallpaper"), category, f1: true });
	}
	/** Chỉ đi qua các cảnh cùng sáng hoặc cùng tối với theme, để chữ luôn đọc được. */
	async run(accessor: ServicesAccessor): Promise<void> {
		const configuration = accessor.get(IConfigurationService);
		const scheme = accessor.get(IThemeService).getColorTheme().type;
		const ids = WALLPAPER_THEMES.filter(theme => theme.light !== isDark(scheme)).map(theme => theme.id);
		const current = resolveWallpaper(configuration.getValue<string>(`${SECTION}.theme`) ?? AUTO, scheme)?.id ?? '';
		const next = nextWallpaper(ids, current);
		if (next) {
			await configuration.updateValue(`${SECTION}.theme`, next, ConfigurationTarget.USER);
		}
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({ id: 'yana.wallpaper.toggle', title: localize2('yanaWallpaper.toggle', "Toggle Wallpaper"), category, f1: true });
	}
	async run(accessor: ServicesAccessor): Promise<void> {
		const configuration = accessor.get(IConfigurationService);
		const storage = accessor.get(IStorageService);
		const current = configuration.getValue<string>(`${SECTION}.theme`) ?? AUTO;
		if (current === OFF) {
			await configuration.updateValue(`${SECTION}.theme`, storage.get(LAST_THEME_KEY, StorageScope.PROFILE, AUTO), ConfigurationTarget.USER);
			return;
		}
		storage.store(LAST_THEME_KEY, current, StorageScope.PROFILE, StorageTarget.USER);
		await configuration.updateValue(`${SECTION}.theme`, OFF, ConfigurationTarget.USER);
	}
});

registerAction2(class extends Action2 {
	constructor() {
		super({ id: 'yana.wallpaper.reset', title: localize2('yanaWallpaper.reset', "Reset Wallpaper Settings"), category, f1: true });
	}
	async run(accessor: ServicesAccessor): Promise<void> {
		const configuration = accessor.get(IConfigurationService);
		for (const key of RESET_KEYS) {
			await configuration.updateValue(`${SECTION}.${key}`, undefined, ConfigurationTarget.USER);
		}
	}
});

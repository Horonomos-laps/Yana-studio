'use strict';
// Báo cho hình nền trong workbench biết đang có bao nhiêu lượt agent chạy. Chỉ gửi một con số.

const vscode = require('vscode');
const { activity } = require('../runtime');
const effects = require('./effects');

const COMMAND = '_yana.wallpaper.agents';
const POWER_QUERY = '_yana.power.onBattery';
const POWER_CHANGED = '_yana.effects.battery';

function activate(context) {
	const send = count => Promise.resolve(vscode.commands.executeCommand(COMMAND, count))
		// Bản editor không có hình nền thì không có lệnh này.
		.catch(error => console.warn(`[yana-agent] wallpaper activity not delivered: ${error.message}`));
	activity.on('turns', send);
	// Webview không được đọc trạng thái pin, nên workbench báo sang đây cho chế độ Tự động tiết kiệm.
	context.subscriptions.push(vscode.commands.registerCommand(POWER_CHANGED, value => effects.setOnBattery(value)));
	Promise.resolve(vscode.commands.executeCommand(POWER_QUERY)).then(value => effects.setOnBattery(value))
		.catch(error => console.warn(`[yana-agent] power state unknown: ${error.message}`));
	context.subscriptions.push({ dispose: () => activity.removeListener('turns', send) });
}

module.exports = { id: 'wallpaper-activity', activate };

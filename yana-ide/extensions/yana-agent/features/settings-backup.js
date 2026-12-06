'use strict';
// SPDX-License-Identifier: GPL-3.0-only
// Back up and restore Yana's own settings (every `yana.*` setting) as one JSON file.
// Secrets are never written: any setting whose name looks like a key, token, secret or password is skipped on both sides.

const vscode = require('vscode');
const fs = require('node:fs/promises');

const FORMAT = 'yana-settings';
const VERSION = 1;
const SECRET_NAME = /key|token|secret|password|credential/i;
const MAX_FILE_BYTES = 256 * 1024;

/** Declared `yana.*` settings from package.json: key -> JSON schema. */
function declared(packageJson) {
	const sections = [].concat(packageJson?.contributes?.configuration || []);
	const result = {};
	for (const section of sections) {
		for (const [key, schema] of Object.entries(section.properties || {})) {
			if (key.startsWith('yana.') && !SECRET_NAME.test(key)) result[key] = schema;
		}
	}
	return result;
}

/** The settings the user changed (global value present), as a plain object. */
function collect(inspect, schemas) {
	const settings = {};
	for (const key of Object.keys(schemas)) {
		const value = inspect(key)?.globalValue;
		if (value !== undefined) settings[key] = value;
	}
	return { format: FORMAT, version: VERSION, settings };
}

function matchesSchema(value, schema) {
	if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false;
	const type = schema.type;
	if (type === 'boolean') return typeof value === 'boolean';
	if (type === 'string') return typeof value === 'string' && value.length <= 4096;
	if (type === 'number' || type === 'integer') {
		if (typeof value !== 'number' || !Number.isFinite(value)) return false;
		if (type === 'integer' && !Number.isInteger(value)) return false;
		return (schema.minimum === undefined || value >= schema.minimum) && (schema.maximum === undefined || value <= schema.maximum);
	}
	if (type === 'array') return Array.isArray(value) && value.length <= 500;
	if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
	return false;
}

/** Splits a parsed backup into settings that may be applied and keys that were refused (with a reason). */
function validate(parsed, schemas) {
	if (!parsed || parsed.format !== FORMAT || typeof parsed.settings !== 'object' || parsed.settings === null || Array.isArray(parsed.settings)) {
		throw new Error('This file is not a Yana settings backup.');
	}
	if (parsed.version !== VERSION) throw new Error(`Unsupported backup version: ${parsed.version}`);
	const accepted = {};
	const refused = [];
	for (const [key, value] of Object.entries(parsed.settings)) {
		if (!Object.hasOwn(schemas, key)) refused.push([key, 'unknown or protected setting']);
		else if (!matchesSchema(value, schemas[key])) refused.push([key, 'value does not match the setting']);
		else accepted[key] = value;
	}
	return { accepted, refused };
}

async function exportSettings(packageJson) {
	const schemas = declared(packageJson);
	const config = vscode.workspace.getConfiguration();
	const backup = collect(key => config.inspect(key), schemas);
	const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file('yana-settings.json'), filters: { JSON: ['json'] }, saveLabel: 'Save backup' });
	if (!target) return;
	await fs.writeFile(target.fsPath, `${JSON.stringify(backup, null, 2)}\n`, 'utf8');
	vscode.window.showInformationMessage(`Saved ${Object.keys(backup.settings).length} Yana settings to ${target.fsPath}`);
}

async function importSettings(packageJson) {
	const schemas = declared(packageJson);
	const [source] = (await vscode.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ['json'] }, openLabel: 'Restore' })) || [];
	if (!source) return;
	const stat = await fs.stat(source.fsPath);
	if (stat.size > MAX_FILE_BYTES) throw new Error('That file is too large to be a Yana settings backup.');
	const { accepted, refused } = validate(JSON.parse(await fs.readFile(source.fsPath, 'utf8')), schemas);
	const count = Object.keys(accepted).length;
	const note = refused.length ? ` ${refused.length} entries will be skipped (${refused.slice(0, 3).map(([key]) => key).join(', ')}${refused.length > 3 ? ', ...' : ''}).` : '';
	const choice = await vscode.window.showWarningMessage(`Restore ${count} Yana settings from this file? They replace your current values.${note}`, { modal: true }, 'Restore');
	if (choice !== 'Restore') return;
	const config = vscode.workspace.getConfiguration();
	for (const [key, value] of Object.entries(accepted)) await config.update(key, value, vscode.ConfigurationTarget.Global);
	vscode.window.showInformationMessage(`Restored ${count} Yana settings.`);
}

module.exports = { declared, collect, validate, exportSettings, importSettings };

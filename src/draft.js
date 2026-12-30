#!/usr/bin/env node
'use strict';

/**
 * Creates a new Hugo draft using the standard drafts archetype.
 * Usage:
 *   new-draft
 *
 * Generates a timestamp-based filename (YYYYMMDD-HHMMSS.md) in the configured
 * drafts directory, writes the archetype front matter without a date: line,
 * then opens the file in VS Code.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const config = require('./config');

function timestampFilename(now = new Date()) {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: config.timezone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hour12: false,
	}).formatToParts(now);
	const get = (type) => parts.find((p) => p.type === type).value;
	let hour = get('hour');

	if (hour === '24') hour = '00';

	return `${get('year')}${get('month')}${get('day')}-${hour}${get('minute')}${get('second')}`;
}

function buildArchetype() {
	return [
		'---',
		'title: ""',
		'description: ""',
		'draft: true',
		'images:',
		'  -',
		'categories:',
		'  -',
		'tags:',
		'  -',
		'---',
		'',
	].join('\n');
}

/** Writes a draft that never takes the place of another one started in the same second. */
function createDraft(draftsDir, now = new Date()) {
	fs.mkdirSync(draftsDir, { recursive: true });

	for (let i = 0; ; i++) {
		const destPath = path.join(draftsDir, `${timestampFilename(new Date(now.getTime() + i * 1000))}.md`);

		try {
			fs.writeFileSync(destPath, buildArchetype(), { encoding: 'utf8', flag: 'wx' });

			return destPath;
		} catch (err) {
			if (err.code !== 'EEXIST') throw err;
		}
	}
}

function main() {
	config.requireHugoSite();

	const destPath = createDraft(path.join(process.cwd(), config.draftsDir));

	console.log(destPath);

	try {
		execFileSync('code', [destPath], { stdio: 'ignore' });
	} catch {
		// VS Code not available — silently continue
	}
}

if (require.main === module) {
	main();
}

module.exports = { buildArchetype, createDraft, timestampFilename };

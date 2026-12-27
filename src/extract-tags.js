#!/usr/bin/env node

/**
 * Extracts all unique categories and tags from published Hugo posts.
 * Outputs a JSON file that can be used for autocomplete/reference.
 */

const fs = require('fs');
const path = require('path');
const config = require('./config');

const CONTENT_DIR = path.join(process.cwd(), config.postsDir);
const OUTPUT_FILE = path.join(process.cwd(), config.vscodeDir, 'tags-categories.json');
const SNIPPETS_FILE = path.join(process.cwd(), config.vscodeDir, 'markdown.code-snippets');

/**
 * Extracts frontmatter from a markdown file (LF or CRLF line endings)
 */
function extractFrontmatter(content) {
	const match = content.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n?---(?:\n|$)/);

	return match ? match[1] : null;
}

function escapeRegex(s) {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanItem(raw) {
	return raw.trim().replace(/^["']|["']$/g, '').trim();
}

/**
 * Parses a frontmatter list value. Supports block lists (`key:` followed by
 * `- item` lines), inline lists (`key: [a, b]`) and single scalars (`key: a`).
 */
function parseListItems(frontmatter, key) {
	const lines = frontmatter.split(/\r?\n/);
	const keyRe = new RegExp(`^${escapeRegex(key)}\\s*:\\s*(.*?)\\s*$`);
	const items = [];

	for (let i = 0; i < lines.length; i++) {
		const m = lines[i].match(keyRe);

		if (!m) continue;

		const rest = m[1];

		if (rest.startsWith('[')) {
			items.push(...rest.replace(/^\[|\]$/g, '').split(',').map(cleanItem));
		} else if (rest) {
			items.push(cleanItem(rest));
		} else {
			for (let j = i + 1; j < lines.length; j++) {
				const itemMatch = lines[j].match(/^\s*-\s*(.*)$/);

				if (itemMatch) {
					items.push(cleanItem(itemMatch[1]));
				} else if (lines[j].trim() !== '') {
					break;
				}
			}
		}

		break;
	}

	return items.filter(Boolean);
}

/**
 * Recursively finds all markdown files
 */
function findMarkdownFiles(dir) {
	const files = [];

	if (!fs.existsSync(dir)) return files;

	const entries = fs.readdirSync(dir, { withFileTypes: true });

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);

		if (entry.isDirectory()) {
			files.push(...findMarkdownFiles(fullPath));
		} else if (entry.isFile() && entry.name.endsWith('.md')) {
			files.push(fullPath);
		}
	}

	return files;
}

/**
 * Names sorted by usage count (most used first). Ties are broken by name so the
 * order doesn't depend on the order the filesystem lists the posts in.
 */
function sortByCount(counts) {
	return Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (a < b ? -1 : 1));
}

function orderCounts(counts, names) {
	return Object.fromEntries(names.map((name) => [name, counts[name]]));
}

/**
 * Carry over generatedAt from the previous output when nothing else changed, so
 * re-running on unchanged posts leaves the file byte-for-byte identical.
 */
function keepTimestampIfUnchanged(data, previousJson) {
	try {
		const { generatedAt } = JSON.parse(previousJson).stats;
		const candidate = { ...data, stats: { ...data.stats, generatedAt } };

		if (generatedAt && JSON.stringify(candidate, null, 2) === previousJson.trimEnd()) return candidate;
	} catch {
		// No usable previous output
	}

	return data;
}

/**
 * Main extraction logic
 */
function extractTagsAndCategories() {
	const categoryCount = {};
	const tagCount = {};

	if (!fs.existsSync(CONTENT_DIR)) {
		console.log(`Posts directory ${CONTENT_DIR} does not exist yet — writing empty tag data.`);
	}

	const files = findMarkdownFiles(CONTENT_DIR);

	console.log(`Found ${files.length} markdown files`);

	for (const file of files) {
		const content = fs.readFileSync(file, 'utf8');
		const frontmatter = extractFrontmatter(content);

		if (!frontmatter) continue;

		// Extract categories
		const fileCategories = parseListItems(frontmatter, 'categories');

		for (const cat of fileCategories) {
			categoryCount[cat] = (categoryCount[cat] || 0) + 1;
		}

		// Extract tags
		const fileTags = parseListItems(frontmatter, 'tags');

		for (const tag of fileTags) {
			tagCount[tag] = (tagCount[tag] || 0) + 1;
		}
	}

	const sortedCategories = sortByCount(categoryCount);
	const sortedTags = sortByCount(tagCount);

	return {
		categories: sortedCategories,
		tags: sortedTags,
		stats: {
			categoryCount: orderCounts(categoryCount, sortedCategories),
			tagCount: orderCounts(tagCount, sortedTags),
			totalCategories: sortedCategories.length,
			totalTags: sortedTags.length,
			totalFiles: files.length,
			generatedAt: new Date().toISOString(),
		},
	};
}

/**
 * Generate snippet prefixes for a tag/category
 */
function generatePrefixes(name) {
	const lower = name.toLowerCase();
	const prefixes = [lower];

	// Add concatenated version for multi-word items (e.g., "Digital Life" -> "digitallife")
	if (name.includes(' ')) {
		const concat = lower.replace(/\s+/g, '');

		if (concat !== lower) {
			prefixes.push(concat);
		}
	}

	// Add common abbreviations
	const abbrevMap = {
		'Technology': ['tech'],
		'Personal': ['pers'],
		'WordPress': ['wp'],
		'Infrastructure': ['infra'],
		'Open Source': ['oss'],
		'Reflection': ['reflect'],
		'Web Development': ['webdev', 'web'],
		'Development': ['dev'],
		'Digital Life': ['digital'],
		'Social Media': ['social'],
		'Education': ['edu'],
		'Self-hosting': ['selfhost'],
		'Content Management Systems': ['cms', 'contentmanagement'],
	};

	if (abbrevMap[name]) {
		prefixes.push(...abbrevMap[name]);
	}

	// Return single string if only one prefix, otherwise return array
	return prefixes.length === 1 ? prefixes[0] : prefixes;
}

/**
 * Generate VSCode snippets from tags and categories
 */
function generateSnippets(data) {
	const snippets = {};

	// Generate category snippets
	for (const category of data.categories) {
		snippets[`Category: ${category}`] = {
			prefix: generatePrefixes(category),
			body: category,
			description: `Category: ${category}`,
		};
	}

	// Generate tag snippets
	for (const tag of data.tags) {
		snippets[`Tag: ${tag}`] = {
			prefix: generatePrefixes(tag),
			body: tag,
			description: `Tag: ${tag}`,
		};
	}

	return snippets;
}

/**
 * Main execution
 */
function main() {
	config.requireHugoSite();

	console.log('Extracting tags and categories from published posts...');

	const previous = fs.existsSync(OUTPUT_FILE) ? fs.readFileSync(OUTPUT_FILE, 'utf8') : '';
	const data = keepTimestampIfUnchanged(extractTagsAndCategories(), previous);

	// Ensure .vscode directory exists
	const vscodePath = path.dirname(OUTPUT_FILE);

	if (!fs.existsSync(vscodePath)) {
		fs.mkdirSync(vscodePath, { recursive: true });
	}

	// Write JSON data file
	fs.writeFileSync(OUTPUT_FILE, JSON.stringify(data, null, 2));

	// Generate and write snippets file
	const snippets = generateSnippets(data);

	fs.writeFileSync(SNIPPETS_FILE, JSON.stringify(snippets, null, 2));

	console.log('\nResults:');
	console.log(`  Categories: ${data.stats.totalCategories}`);
	console.log(`  Tags: ${data.stats.totalTags}`);
	console.log(`  Files processed: ${data.stats.totalFiles}`);
	console.log('\nOutput written to:');
	console.log(`  - ${OUTPUT_FILE}`);
	console.log(`  - ${SNIPPETS_FILE}`);
	console.log('\nMost used categories:');
	data.categories.slice(0, 5).forEach((cat) => {
		console.log(`  - ${cat} (${data.stats.categoryCount[cat]} posts)`);
	});
	console.log('\nMost used tags:');
	data.tags.slice(0, 10).forEach((tag) => {
		console.log(`  - ${tag} (${data.stats.tagCount[tag]} posts)`);
	});
}

if (require.main === module) {
	main();
}

module.exports = { extractFrontmatter, parseListItems, generatePrefixes, findMarkdownFiles, sortByCount, keepTimestampIfUnchanged, main };

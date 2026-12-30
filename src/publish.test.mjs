import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
	processContent,
	splitFrontMatter,
	ensureLine,
	ensurePlaceholderList,
	getScalarValue,
	removeKey,
	extractListValues,
	hasCategory,
	parseTitleFromFm,
	yamlQuote,
	isValidDateString,
	normalizeDraftPath,
	isDraftPath,
	titleFromBasename,
	slugify,
	stripQuotes,
	chicagoAt8AM,
	formatChicagoDateTitle,
	formatChicagoTime,
} = require('./publish.js');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Produces a body string of exactly n space-separated words.
function words(n) {
	return Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
}

// Mirrors the output of `hugo new content/drafts/<file>.md` using the drafts
// archetype, followed by the perl one-liner that strips the date: line.
// Callers can override any field; categories/tags default to placeholder lists.
function makeDraft({
	title = '',
	description = '',
	categories = null, // null → placeholder "  -", array → real values
	tags = null,       // null → placeholder "  -", array → real values
	body = '',
	publishDate,
} = {}) {
	const lines = [
		'---',
		`title: "${title}"`,
		`description: "${description}"`,
		'draft: true',
		'images:',
		'  -',
		'categories:',
	];

	if (categories === null) {
		lines.push('  -');
	} else {
		for (const c of categories) lines.push(`  - ${c}`);
	}

	lines.push('tags:');

	if (tags === null) {
		lines.push('  -');
	} else {
		for (const t of tags) lines.push(`  - ${t}`);
	}

	if (publishDate !== undefined) lines.push(`publishDate: ${publishDate}`);

	lines.push('---');

	if (body) lines.push('', body);

	return lines.join('\n');
}

const NOW_STAMP   = '2026-05-04T10:00:00-05:00';
const LATER_STAMP = '2026-06-01T08:00:00-05:00';
const DRAFT_PATH  = 'content/drafts/my-post.md';

// ---------------------------------------------------------------------------
// splitFrontMatter
// ---------------------------------------------------------------------------

test('splitFrontMatter: parses standard frontmatter', () => {
	const { fm, body, had } = splitFrontMatter('---\ntitle: foo\n---\nbody text');

	assert.equal(had, true);
	assert.ok(fm.includes('title: foo'));
	assert.ok(body.includes('body text'));
});

test('splitFrontMatter: returns had=false when no opening ---', () => {
	const { had, body } = splitFrontMatter('just body text');

	assert.equal(had, false);
	assert.equal(body, 'just body text');
});

test('splitFrontMatter: handles empty frontmatter block', () => {
	const { fm, had } = splitFrontMatter('---\n---\nbody');

	assert.equal(had, true);
	assert.equal(fm, '');
});

test('splitFrontMatter: body after closing --- is preserved', () => {
	const { body } = splitFrontMatter('---\nfoo: bar\n---\nline1\nline2');

	assert.ok(body.includes('line1'));
	assert.ok(body.includes('line2'));
});

test('splitFrontMatter: trailing newline in fm preserved for list parsing', () => {
	// Regression: when closing --- immediately follows a list item, the \n
	// before --- must remain in fm so extractListValues can match.
	const text = '---\ncategories:\n  - Personal\n---\nbody';
	const { fm } = splitFrontMatter(text);

	assert.ok(fm.endsWith('\n'), 'fm should end with newline');
	assert.ok(fm.includes('  - Personal'));
});

// ---------------------------------------------------------------------------
// slugify
// ---------------------------------------------------------------------------

test('slugify: lowercases and hyphenates spaces', () => {
	assert.equal(slugify('Hello World'), 'hello-world');
});

test('slugify: strips special characters', () => {
	assert.equal(slugify('It\'s Great!'), 'its-great');
});

test('slugify: collapses multiple hyphens', () => {
	assert.equal(slugify('a--b---c'), 'a-b-c');
});

// The same examples are in Hugo Manager, so both give a post the same file name.
for (const [title, name] of JSON.parse(readFileSync(new URL('./fixtures/names.json', import.meta.url), 'utf8'))) {
	test(`slugify: ${title}`, () => {
		assert.equal(slugify(title), name);
	});
}

const shared = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const { morning, notDays, empty } = shared('dates.json');

test('chicagoAt8AM: gives the same dates as Hugo Manager', () => {
	for (const [day, written] of morning) assert.equal(chicagoAt8AM(day), written);
});

test('isValidDateString: refuses the same text as Hugo Manager', () => {
	for (const day of notDays) assert.equal(isValidDateString(day), false, day);
});

test('extractListValues: reads the same placeholders as nothing as Hugo Manager', () => {
	for (const fm of empty) assert.deepEqual(extractListValues(fm, 'tags'), [], fm);
});

for (const { about, day, draft, file, fields, body } of shared('drafts.json')) {
	test(`processContent: ${about}`, () => {
		const { slug, updated } = processContent(draft, 'later', 'x', '', chicagoAt8AM(day), 'content/drafts/x.md', { notes: false });
		const { fm, body: written } = splitFrontMatter(updated.replace(/\r\n/g, '\n'));

		assert.equal(`${day.slice(0, 4)}/${day.slice(5)}-${slug}.md`, file);
		assert.equal(getScalarValue(fm, 'draft'), 'false');
		assert.equal(parseTitleFromFm(fm), fields.title);
		assert.equal(getScalarValue(fm, 'date'), fields.date);
		assert.equal(stripQuotes(getScalarValue(fm, 'description') ?? ''), fields.description[0] ?? '');

		for (const name of ['images', 'categories', 'tags']) assert.deepEqual(extractListValues(fm, name), fields[name], name);

		assert.equal(written, body.replace(/\r\n/g, '\n'));
		assert.equal(updated.includes('\r\n'), draft.includes('\r\n'));
	});
}

test('slugify: falls back to "post" for empty string', () => {
	assert.equal(slugify(''), 'post');
});

// ---------------------------------------------------------------------------
// parseTitleFromFm
// ---------------------------------------------------------------------------

test('parseTitleFromFm: returns quoted title without quotes', () => {
	assert.equal(parseTitleFromFm('title: "My Post"'), 'My Post');
});

test('parseTitleFromFm: returns unquoted title', () => {
	assert.equal(parseTitleFromFm('title: My Post'), 'My Post');
});

test('parseTitleFromFm: returns null when title key is absent', () => {
	assert.equal(parseTitleFromFm('draft: true\n'), null);
});

test('parseTitleFromFm: returns null for empty quoted title (archetype default)', () => {
	assert.equal(parseTitleFromFm('title: ""\n'), null);
});

// ---------------------------------------------------------------------------
// titleFromBasename
// ---------------------------------------------------------------------------

test('titleFromBasename: hyphen-separated becomes Title Case', () => {
	assert.equal(titleFromBasename('my-draft-post'), 'My Draft Post');
});

test('titleFromBasename: underscore-separated becomes Title Case', () => {
	assert.equal(titleFromBasename('my_draft_post'), 'My Draft Post');
});

// ---------------------------------------------------------------------------
// extractListValues
// ---------------------------------------------------------------------------

test('extractListValues: reads YAML list items', () => {
	const fm = 'tags:\n  - foo\n  - bar\n';

	assert.deepEqual(extractListValues(fm, 'tags'), ['foo', 'bar']);
});

test('extractListValues: strips quotes from items', () => {
	const fm = 'tags:\n  - "foo"\n  - \'bar\'\n';

	assert.deepEqual(extractListValues(fm, 'tags'), ['foo', 'bar']);
});

test('extractListValues: returns [] for key not present', () => {
	assert.deepEqual(extractListValues('title: foo\n', 'tags'), []);
});

test('extractListValues: returns [] for archetype placeholder list (  -)', () => {
	assert.deepEqual(extractListValues('tags:\n  -\n', 'tags'), []);
});

// ---------------------------------------------------------------------------
// hasCategory
// ---------------------------------------------------------------------------

test('hasCategory: finds match in categories key', () => {
	assert.equal(hasCategory('categories:\n  - Technology\n', 'Technology'), true);
});

test('hasCategory: finds match in category key (singular)', () => {
	assert.equal(hasCategory('category:\n  - Personal\n', 'personal'), true);
});

test('hasCategory: is case-insensitive', () => {
	assert.equal(hasCategory('categories:\n  - PERSONAL\n', 'personal'), true);
});

test('hasCategory: returns false for placeholder list', () => {
	assert.equal(hasCategory('categories:\n  -\n', 'personal'), false);
});

test('hasCategory: returns false when not present', () => {
	assert.equal(hasCategory('categories:\n  - Technology\n', 'personal'), false);
});

// ---------------------------------------------------------------------------
// getScalarValue / ensureLine / removeKey
// ---------------------------------------------------------------------------

test('getScalarValue: reads a scalar front matter value', () => {
	assert.equal(getScalarValue('date: 2026-05-04\n', 'date'), '2026-05-04');
});

test('getScalarValue: returns null when key absent', () => {
	assert.equal(getScalarValue('title: foo\n', 'date'), null);
});

test('ensureLine: adds a new key when absent', () => {
	const result = ensureLine('title: foo\n', 'draft', 'false');

	assert.ok(result.includes('draft: false'));
});

test('ensureLine: overwrites an existing key', () => {
	const result = ensureLine('draft: true\n', 'draft', 'false');

	assert.ok(result.includes('draft: false'));
	assert.ok(!result.includes('draft: true'));
});

test('removeKey: removes a scalar key', () => {
	const result = removeKey('publishDate: 2026-01-01\ntitle: foo\n', 'publishDate');

	assert.ok(!result.includes('publishDate'));
	assert.ok(result.includes('title: foo'));
});

test('removeKey: removes a list key and its items', () => {
	const result = removeKey('tags:\n  - foo\n  - bar\ntitle: x\n', 'tags');

	assert.ok(!result.includes('tags:'));
	assert.ok(result.includes('title: x'));
});

test('removeKey: removes placeholder list', () => {
	const result = removeKey('tags:\n  -\ntitle: x\n', 'tags');

	assert.ok(!result.includes('tags:'));
	assert.ok(result.includes('title: x'));
});

// ---------------------------------------------------------------------------
// chicagoAt8AM
// ---------------------------------------------------------------------------

test('chicagoAt8AM: returns CST offset in winter', () => {
	assert.equal(chicagoAt8AM('2026-01-15'), '2026-01-15T08:00:00-06:00');
});

test('chicagoAt8AM: returns CDT offset in summer', () => {
	assert.equal(chicagoAt8AM('2026-07-15'), '2026-07-15T08:00:00-05:00');
});

// ---------------------------------------------------------------------------
// processContent — note detection
// ---------------------------------------------------------------------------

test('processContent: placeholder categories (no real cats) → note', () => {
	const text = makeDraft({ body: words(10) });
	const { typeDir } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(typeDir, 'notes');
});

test('processContent: personal category with short body → note', () => {
	const text = makeDraft({ categories: ['Personal'], body: words(10) });
	const { typeDir } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(typeDir, 'notes');
});

test('processContent: non-personal category with tags → post', () => {
	const text = makeDraft({ title: 'My Post', categories: ['Technology'], tags: ['JavaScript'], body: words(10) });
	const { typeDir } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(typeDir, 'posts');
});

test('processContent: long post (>=350 words) with categories → post', () => {
	const text = makeDraft({ title: 'Long Post', categories: ['Technology'], tags: ['Go'], body: words(350) });
	const { typeDir } = processContent(text, 'now', 'long-post', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(typeDir, 'posts');
});

test('processContent: long personal post (>=350 words) with categories and tags → post', () => {
	const text = makeDraft({ title: 'Long Personal Post', categories: ['Personal'], tags: ['Music'], body: words(350) });
	const { typeDir } = processContent(text, 'now', 'long-personal-post', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(typeDir, 'posts');
});

// ---------------------------------------------------------------------------
// processContent — frontmatter mutations
// ---------------------------------------------------------------------------

test('processContent: sets draft: false', () => {
	const text = makeDraft({ title: 'My Post', categories: ['Tech'], tags: ['go'], body: words(10) });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(updated.includes('draft: false'));
	assert.ok(!updated.includes('draft: true'));
});

test('processContent: sets date to dateStamp in now mode', () => {
	const text = makeDraft({ title: 'My Post', categories: ['Tech'], tags: ['go'], body: words(10) });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(updated.includes(`date: ${NOW_STAMP}`));
});

test('processContent: sets date to publishStamp in later mode', () => {
	const text = makeDraft({ title: 'My Post', categories: ['Tech'], tags: ['go'], body: words(10) });
	const { updated } = processContent(text, 'later', 'my-post', '', LATER_STAMP, DRAFT_PATH);

	assert.ok(updated.includes(`date: ${LATER_STAMP}`));
});

test('processContent: removes publishDate key', () => {
	const text = makeDraft({ title: 'My Post', categories: ['Tech'], tags: ['go'], publishDate: '2026-01-01', body: words(10) });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(!updated.includes('publishDate'));
});

test('processContent: slug is derived from frontmatter title', () => {
	const text = makeDraft({ title: 'Hello World', categories: ['Tech'], tags: ['go'], body: words(10) });
	const { slug } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(slug, 'hello-world');
});

test('processContent: body content is preserved', () => {
	const body = 'This is the body. ' + words(5);
	const text = makeDraft({ title: 'My Post', categories: ['Tech'], tags: ['go'], body });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(updated.includes('This is the body.'));
});

// ---------------------------------------------------------------------------
// processContent — post-specific frontmatter
// ---------------------------------------------------------------------------

test('processContent: preserves existing description for post', () => {
	const text = makeDraft({ title: 'My Post', description: 'Existing desc', categories: ['Tech'], tags: ['go'], body: words(10) });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(updated.includes('description: "Existing desc"'));
});

test('processContent: retains placeholder description when post has no description set', () => {
	// Archetype provides description: "" — processContent should not overwrite it
	const text = makeDraft({ title: 'My Post', categories: ['Tech'], tags: ['go'], body: words(10) });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(updated.includes('description:'));
});

test('processContent: categories block is present in published post', () => {
	const text = makeDraft({ title: 'My Post', categories: ['Technology'], tags: ['go'], body: words(10) });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(updated.includes('categories:'));
});

test('processContent: tags block is present in published post', () => {
	const text = makeDraft({ title: 'My Post', categories: ['Technology'], tags: ['go'], body: words(10) });
	const { updated } = processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(updated.includes('tags:'));
});

// ---------------------------------------------------------------------------
// processContent — note-specific frontmatter
// ---------------------------------------------------------------------------

test('processContent: strips tags from note', () => {
	const text = makeDraft({ body: words(5) });
	const { updated } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(!updated.includes('tags:'));
});

test('processContent: strips categories from note', () => {
	const text = makeDraft({ categories: ['Personal'], body: words(5) });
	const { updated } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(!updated.includes('categories:'));
});

test('processContent: strips description from note', () => {
	const text = makeDraft({ body: words(5) });
	const { updated } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(!updated.includes('description:'));
});

test('processContent: strips images from note', () => {
	const text = makeDraft({ body: words(5) });
	const { updated } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH);

	assert.ok(!updated.includes('images:'));
});

// ---------------------------------------------------------------------------
// processContent — no frontmatter input
// ---------------------------------------------------------------------------

test('processContent: handles draft with no frontmatter as note', () => {
	const { typeDir } = processContent(words(5), 'now', 'quick-note', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(typeDir, 'notes');
});

test('extractListValues: empty placeholder list does not pick up the next key\'s items', () => {
	assert.deepEqual(extractListValues('categories:\n  -\ntags:\n  - Life\n', 'categories'), []);
});

test('processContent: short draft with tags but placeholder categories → note', () => {
	const text = makeDraft({ tags: ['Life'], body: words(10) });
	const { typeDir } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH);

	assert.equal(typeDir, 'notes');
});

// ---------------------------------------------------------------------------
// processContent — notes turned off
// ---------------------------------------------------------------------------

const NOTES_OFF = { notes: false };

test('processContent: notes off — short personal draft → post', () => {
	const text = makeDraft({ title: 'Short Personal', categories: ['Personal'], tags: ['Life'], body: words(10) });
	const { typeDir, updated } = processContent(text, 'now', 'short-personal', NOW_STAMP, '', DRAFT_PATH, NOTES_OFF);

	assert.equal(typeDir, 'posts');
	assert.match(updated, /^categories:\n {2}- Personal$/m);
	assert.match(updated, /^description: ""$/m);
});

test('processContent: notes off — short draft with no categories throws category error', () => {
	const text = makeDraft({ title: 'Short', tags: ['Life'], body: words(10) });

	assert.throws(
		() => processContent(text, 'now', 'short', NOW_STAMP, '', DRAFT_PATH, NOTES_OFF),
		/must have at least one category/,
	);
});

test('processContent: notes off — untitled short draft gets no date title', () => {
	const text = makeDraft({ categories: ['Personal'], tags: ['Life'], body: words(10) });

	assert.throws(
		() => processContent(text, 'now', 'untitled', NOW_STAMP, '', DRAFT_PATH, NOTES_OFF),
		/must have a title/,
	);
});

test('processContent: notes explicitly on behaves like the default', () => {
	const text = makeDraft({ body: words(10) });
	const { typeDir } = processContent(text, 'now', 'a-note', NOW_STAMP, '', DRAFT_PATH, { notes: true });

	assert.equal(typeDir, 'notes');
});

// ---------------------------------------------------------------------------
// processContent — error cases
// ---------------------------------------------------------------------------

test('processContent: throws for 350+ word draft with no real categories', () => {
	const text = makeDraft({ body: words(350) });

	assert.throws(
		() => processContent(text, 'now', 'long-post', NOW_STAMP, '', DRAFT_PATH),
		/notes must be under 350 words/,
	);
});

test('processContent: throws for post without a frontmatter title', () => {
	// title: "" is the archetype default — parseTitleFromFm returns null
	const text = makeDraft({ categories: ['Technology'], tags: ['go'], body: words(10) });

	assert.throws(
		() => processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH),
		/must have a title/,
	);
});

test('processContent: throws for post with placeholder tags only', () => {
	// tags: - (placeholder) counts as no tags
	const text = makeDraft({ title: 'My Post', categories: ['Technology'], body: words(10) });

	assert.throws(
		() => processContent(text, 'now', 'my-post', NOW_STAMP, '', DRAFT_PATH),
		/must have at least one tag/,
	);
});

// ---------------------------------------------------------------------------
// stripQuotes
// ---------------------------------------------------------------------------

test('stripQuotes: strips double quotes', () => {
	assert.equal(stripQuotes('"hello"'), 'hello');
});

test('stripQuotes: strips single quotes', () => {
	assert.equal(stripQuotes('\'hello\''), 'hello');
});

test('stripQuotes: returns value unchanged when no quotes', () => {
	assert.equal(stripQuotes('hello'), 'hello');
});

test('stripQuotes: preserves internal spaces', () => {
	assert.equal(stripQuotes('"hello world"'), 'hello world');
});

test('stripQuotes: trims surrounding whitespace', () => {
	assert.equal(stripQuotes('  hello  '), 'hello');
});

// ---------------------------------------------------------------------------
// ensurePlaceholderList
// ---------------------------------------------------------------------------

test('ensurePlaceholderList: adds placeholder when key is absent', () => {
	const result = ensurePlaceholderList('title: foo\n', 'tags');

	assert.ok(result.includes('tags:\n  -\n'));
});

test('ensurePlaceholderList: does not add when list with items already present', () => {
	const fm = 'tags:\n  - go\n';
	const result = ensurePlaceholderList(fm, 'tags');

	assert.equal(result, fm);
});

test('ensurePlaceholderList: does not add when placeholder already present', () => {
	const fm = 'tags:\n  -\n';
	const result = ensurePlaceholderList(fm, 'tags');

	assert.equal(result, fm);
});

// ---------------------------------------------------------------------------
// formatChicagoDateTitle / formatChicagoTime
// ---------------------------------------------------------------------------

test('formatChicagoDateTitle: formats as Weekday, DD Month, YYYY', () => {
	assert.equal(formatChicagoDateTitle('2026-05-04T10:00:00-05:00'), 'Monday, 04 May, 2026');
});

test('formatChicagoDateTitle: uses Chicago time (CDT in summer)', () => {
	// 2026-07-15 is a Wednesday
	assert.equal(formatChicagoDateTitle('2026-07-15T08:00:00-05:00'), 'Wednesday, 15 July, 2026');
});

test('formatChicagoTime: returns HH:MM in 24-hour format', () => {
	assert.equal(formatChicagoTime('2026-05-04T10:30:00-05:00'), '10:30');
});

test('formatChicagoTime: pads minutes to two digits', () => {
	assert.equal(formatChicagoTime('2026-05-04T08:05:00-05:00'), '08:05');
});

// ---------------------------------------------------------------------------
// Title quoting
// ---------------------------------------------------------------------------

test('parseTitleFromFm: unescapes double-quoted titles', () => {
	assert.equal(parseTitleFromFm('title: "Why \\"AI\\" is hype"'), 'Why "AI" is hype');
});

test('parseTitleFromFm: unescapes single-quoted titles', () => {
	assert.equal(parseTitleFromFm('title: \'It\'\'s here\''), 'It\'s here');
});

test('yamlQuote: escapes backslashes and double quotes', () => {
	assert.equal(yamlQuote('a "b" \\c'), '"a \\"b\\" \\\\c"');
});

test('processContent: writes valid YAML for titles containing double quotes', () => {
	for (const titleLine of ['title: \'Why "AI" is hype\'', 'title: "Why \\"AI\\" is hype"', 'title: Why "AI" is hype']) {
		const text = `---\n${titleLine}\ncategories:\n  - Tech\ntags:\n  - ai\n---\n` + 'word '.repeat(400);
		const { updated, slug } = processContent(text, 'now', 'x', '2026-01-01T08:00:00-06:00', '', 'd');

		assert.match(updated, /^title: "Why \\"AI\\" is hype"$/m);
		assert.equal(slug, 'why-ai-is-hype');
	}
});

// ---------------------------------------------------------------------------
// isValidDateString
// ---------------------------------------------------------------------------

test('isValidDateString: accepts real dates including leap days', () => {
	assert.equal(isValidDateString('2026-01-05'), true);
	assert.equal(isValidDateString('2028-02-29'), true);
});

test('isValidDateString: rejects impossible dates', () => {
	for (const d of ['2026-02-31', '2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31']) {
		assert.equal(isValidDateString(d), false, d);
	}
});

test('isValidDateString: rejects malformed input', () => {
	for (const d of ['', '2026-1-5', '01/05/2026', '2026-01-05T08:00']) {
		assert.equal(isValidDateString(d), false, d);
	}
});

// ---------------------------------------------------------------------------
// normalizeDraftPath / isDraftPath
// ---------------------------------------------------------------------------

test('normalizeDraftPath: accepts relative, ./-prefixed and absolute paths', () => {
	const cwd = '/site';

	assert.equal(normalizeDraftPath('content/drafts/a.md', cwd), 'content/drafts/a.md');
	assert.equal(normalizeDraftPath('./content/drafts/a.md', cwd), 'content/drafts/a.md');
	assert.equal(normalizeDraftPath('/site/content/drafts/a.md', cwd), 'content/drafts/a.md');
	assert.equal(normalizeDraftPath('content/posts/../drafts/a.md', cwd), 'content/drafts/a.md');
});

test('isDraftPath: requires a .md file under the drafts directory', () => {
	assert.equal(isDraftPath('content/drafts/a.md', 'content/drafts'), true);
	assert.equal(isDraftPath('content/drafts/a.md', './content/drafts/'), true);
	assert.equal(isDraftPath('content/drafts/a.txt', 'content/drafts'), false);
	assert.equal(isDraftPath('content/posts/a.md', 'content/drafts'), false);
	assert.equal(isDraftPath('content/drafts-old/a.md', 'content/drafts'), false);
	assert.equal(isDraftPath('../content/drafts/a.md', 'content/drafts'), false);
});

test('processContent: keeps $ sequences in titles intact', () => {
	const title = 'Making $$ with $& and $\' in titles';
	const { updated } = processContent(makeDraft({ title, categories: ['Technology'], tags: ['a'] }), 'now', 'x', '2026-01-01T00:00:00-06:00', '', 'x');

	assert.ok(updated.includes(`title: "${title}"\n`), updated);
});

test('getScalarValue: an empty key does not read the next line', () => {
	assert.equal(getScalarValue('date:\ndraft: true\n', 'date'), '');
});

test('parseTitleFromFm: an empty title does not read the next line', () => {
	assert.equal(parseTitleFromFm('title:\ndescription: "d"\n'), null);
});

test('processContent: notes off — bare categories: key throws category error', () => {
	assert.throws(
		() => processContent('---\ntitle: "x"\ncategories:\ntags:\n  - a\n---\n\nbody\n', 'now', 'x', '2026-01-01T00:00:00-06:00', '', 'x', { notes: false }),
		/at least one category/,
	);
});

test('extractListValues: reads inline lists', () => {
	assert.deepEqual(extractListValues('tags: [a, "b c"]\n', 'tags'), ['a', 'b c']);
	assert.deepEqual(extractListValues('tags: []\n', 'tags'), []);
});

test('processContent: publishes inline and scalar categories and tags unchanged', () => {
	for (const [categories, tags] of [['[Technology]', '[a, b]'], ['Technology', 'a']]) {
		const draft = `---\ntitle: "x"\ncategories: ${categories}\ntags: ${tags}\n---\n\nbody\n`;
		const { updated } = processContent(draft, 'now', 'x', '2026-01-01T00:00:00-06:00', '', 'x');

		assert.equal(updated.match(/^categories:/gm).length, 1);
		assert.equal(updated.match(/^tags:/gm).length, 1);
		assert.ok(updated.includes(`categories: ${categories}\ntags: ${tags}\n`));
	}
});

test('processContent: publishes CRLF drafts and keeps their line endings', () => {
	const draft = '---\ntitle: "x"\ncategories:\n  - Technology\ntags:\n  - a\n---\n\nbody\n';
	const args = ['now', 'x', '2026-01-01T00:00:00-06:00', '', 'x', { notes: false }];
	const { updated } = processContent(draft.replace(/\n/g, '\r\n'), ...args);

	assert.equal(updated, processContent(draft, ...args).updated.replace(/\n/g, '\r\n'));
});

test('slugify: transliterates accented letters', () => {
	assert.equal(slugify('Café Résumé'), 'cafe-resume');
});

/**
 * Reads a sentence typed into the search box ("excel of salary sent by amit last month") into
 * filters and the words left to search for. Fixed rules, no model: instant, and the same sentence
 * always gives the same result. Anything not recognised stays an ordinary search word.
 */

export type SearchPartKind = 'from' | 'to' | 'date' | 'type' | 'attachment';

export const SEARCH_PART_KINDS: SearchPartKind[] = ['from', 'to', 'date', 'type', 'attachment'];

export interface Person {
	address: string;
	name: string;
}

export interface UnderstoodQuery {
	/** What the sentence is about, for matching by meaning. */
	topic: string;
	/** The topic without filler words, for matching by words. */
	keywords: string;
	from?: string[];
	to?: string[];
	dateFrom?: string;
	dateTo?: string;
	/** File name endings an attachment must have. */
	extensions?: string[];
	hasAttachments?: boolean;
	/** What was read out of the sentence, to show the user. */
	understood: { kind: SearchPartKind; value: string }[];
	/** The whole sentence was quoted: find exactly those words. */
	exact: boolean;
}

const FILLER = new Set(
	(
		'a an the of to from in on at by for with about regarding related relating is are was were ' +
		'be been what which who when where how did do does we i me my our you your please show ' +
		'find search get give list all any some mail mails email emails message messages sent send ' +
		'received receive and or that this these those it its him her them there their can ' +
		'ka ke ki ko se ne me mein hai tha thi the bare baare kya wala wale wali bheja bheji ' +
		'bheje bhej mujhe hamne humne aur'
	).split(' ')
);

/** Words that, before "to", make it a recipient rather than "how to ..." or "related to ...". */
const SENDING = /^(sent|send|mail|mails|email|emails|shared|share|forwarded|forward|reply|replied|addressed|wrote|written)$/;

const MONTHS = [
	'january',
	'february',
	'march',
	'april',
	'may',
	'june',
	'july',
	'august',
	'september',
	'october',
	'november',
	'december',
];
const MONTH = `(${MONTHS.map((m) => (m === 'may' ? m : `${m.slice(0, 3)}(?:${m.slice(3)})?`)).join('|')}|sept)`;
const YEAR = '((?:19|20)\\d\\d)';

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether every word of the phrase is one of the given words. */
const covers = (have: string[], phrase: string[]) => phrase.every((word) => have.includes(word));

/**
 * The addresses a typed name stands for. Display names are tried first, so "hr" finds the
 * HR Department and not every address that merely has "hr" in it.
 */
export function findPeople(phrase: string, people: Person[]): string[] {
	const wanted = words(phrase);
	if (!wanted.length || wanted.some((word) => word.length < 2 || FILLER.has(word))) return [];
	if (phrase.includes('@')) {
		const address = phrase.toLowerCase();
		return unique(people.filter((p) => p.address === address).map((p) => p.address));
	}
	const byName = people.filter((p) => covers(words(p.name), wanted));
	const found = byName.length ? byName : people.filter((p) => covers(words(p.address), wanted));
	return unique(found.map((p) => p.address));
}

const unique = (values: string[]) => Array.from(new Set(values));

const iso = (date: Date) => date.toISOString().slice(0, 10);
const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day));
const monthRange = (year: number, month: number) => [
	iso(utc(year, month, 1)),
	iso(utc(year, month + 1, 0)),
];

interface DateRule {
	pattern: RegExp;
	range: (match: RegExpMatchArray, today: Date) => [string | undefined, string | undefined];
}

function dateRules(): DateRule[] {
	const monthIndex = (name: string) => MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3)));
	// Without a year, the latest such month that has already begun.
	const yearFor = (month: number, year: string | undefined, today: Date) =>
		year
			? Number(year)
			: today.getUTCFullYear() - (month > today.getUTCMonth() ? 1 : 0);
	const bounded = (word: string, start: string, end: string): [string | undefined, string | undefined] => {
		const previous = (day: string) => iso(new Date(Date.parse(day) - 86400000));
		const next = (day: string) => iso(new Date(Date.parse(day) + 86400000));
		if (word === 'after') return [next(end), undefined];
		if (word === 'since') return [start, undefined];
		if (word === 'before') return [undefined, previous(start)];
		return [start, end];
	};
	const back = (today: Date, days: number) =>
		iso(utc(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - days));
	/** Monday of this week. */
	const monday = (today: Date) => (today.getUTCDay() + 6) % 7;

	return [
		{
			pattern: /\b(?:in |during |from )?(?:the )?(?:last|past) (\d{1,3}) (day|week|month|year)s?\b/i,
			range: (m, today) => {
				const days = { day: 1, week: 7, month: 30, year: 365 }[m[2].toLowerCase()]!;
				return [back(today, Number(m[1]) * days), iso(today)];
			},
		},
		{
			pattern: /\b(?:today|aaj)\b/i,
			range: (_, today) => [iso(today), iso(today)],
		},
		{
			pattern: /\byesterday\b/i,
			range: (_, today) => [back(today, 1), back(today, 1)],
		},
		{
			pattern: /\b(?:(this|last) week|(pichle) (?:hafte|week))\b/i,
			range: (m, today) => {
				const start = monday(today);
				return m[1]?.toLowerCase() === 'this'
					? [back(today, start), iso(today)]
					: [back(today, start + 7), back(today, start + 1)];
			},
		},
		{
			pattern: /\b(?:(this|last) month|(pichle) (?:mahine|month))\b/i,
			range: (m, today) => {
				const month = today.getUTCMonth() - (m[1]?.toLowerCase() === 'this' ? 0 : 1);
				const [start, end] = monthRange(today.getUTCFullYear(), month);
				return [start, end];
			},
		},
		{
			pattern: /\b(?:(this|last) year|(pichle) (?:saal|year))\b/i,
			range: (m, today) => {
				const year = today.getUTCFullYear() - (m[1]?.toLowerCase() === 'this' ? 0 : 1);
				return [`${year}-01-01`, `${year}-12-31`];
			},
		},
		{
			// "may" is also an ordinary word, so a month needs a word before it or a year after it.
			pattern: new RegExp(`\\b(in|during|after|since|before) ${MONTH}(?:,? ${YEAR})?\\b`, 'i'),
			range: (m, today) => {
				const month = monthIndex(m[2].toLowerCase());
				const [start, end] = monthRange(yearFor(month, m[3], today), month);
				return bounded(m[1].toLowerCase(), start, end);
			},
		},
		{
			pattern: new RegExp(`\\b${MONTH},? ${YEAR}\\b`, 'i'),
			range: (m, today) => {
				const month = monthIndex(m[1].toLowerCase());
				const [start, end] = monthRange(yearFor(month, m[2], today), month);
				return [start, end];
			},
		},
		{
			// A bare year is often part of a title ("Leave Policy 2026"), so it needs a word before it.
			pattern: new RegExp(`\\b(in|during|after|since|before|year) ${YEAR}\\b`, 'i'),
			range: (m) => bounded(m[1].toLowerCase(), `${m[2]}-01-01`, `${m[2]}-12-31`),
		},
	];
}

const FILE_TYPES: { pattern: RegExp; label: string; extensions: string[] }[] = [
	{ pattern: /\bpdfs?(?: files?)?\b/i, label: 'PDF', extensions: ['pdf'] },
	{
		pattern: /\b(?:excel|xlsx?|spreadsheets?)(?: (?:sheets?|files?))?\b/i,
		label: 'Excel',
		extensions: ['xls', 'xlsx', 'xlsm', 'csv'],
	},
	{
		pattern: /\b(?:word (?:docs?|documents?|files?)|docx)\b/i,
		label: 'Word',
		extensions: ['doc', 'docx'],
	},
	{
		pattern: /\b(?:ppts?|pptx|powerpoints?)(?: files?)?\b/i,
		label: 'PowerPoint',
		extensions: ['ppt', 'pptx'],
	},
	{ pattern: /\bzip(?: files?)?\b/i, label: 'Zip', extensions: ['zip', 'rar', '7z'] },
];

const WITH_ATTACHMENT = /\b(?:(?:with|having|has) (?:an? )?)?attach(?:ment|ments|ed)\b/i;

const NAME = '([\\p{L}\\p{N}][\\p{L}\\p{N}._@-]*)';

/**
 * Finds "from X" or "to X" where X is somebody in the archive. Up to three words are taken as the
 * name, longest first; words naming nobody are left in the sentence.
 */
function takePerson(
	text: string,
	lead: RegExp,
	people: Person[],
	accept: (before: string[]) => boolean
): { text: string; typed: string; addresses: string[] } | undefined {
	for (const match of text.matchAll(lead)) {
		const before = words(text.slice(0, match.index));
		if (!accept(before)) continue;
		const start = match.index! + match[0].length;
		const following = Array.from(text.slice(start).matchAll(new RegExp(NAME, 'gu'))).slice(0, 3);
		for (let count = following.length; count > 0; count--) {
			const last = following[count - 1];
			const end = start + last.index! + last[0].length;
			const typed = text.slice(start, end).trim().replace(/[.,]+$/, '');
			const addresses = findPeople(typed, people);
			if (addresses.length) {
				return {
					text: `${text.slice(0, match.index)} ${text.slice(end)}`,
					typed,
					addresses,
				};
			}
		}
	}
	return undefined;
}

/** "amit ne bheja", "hr ko bheja": the name comes before the word that says which way it went. */
function takePersonBefore(
	text: string,
	mark: RegExp,
	people: Person[]
): { text: string; typed: string; addresses: string[] } | undefined {
	for (const match of text.matchAll(mark)) {
		const preceding = Array.from(
			text.slice(0, match.index).matchAll(new RegExp(NAME, 'gu'))
		).slice(-3);
		for (const first of preceding) {
			const typed = text.slice(first.index, match.index).trim();
			const addresses = findPeople(typed, people);
			if (addresses.length) {
				return {
					text: `${text.slice(0, first.index)} ${text.slice(match.index! + match[0].length)}`,
					typed,
					addresses,
				};
			}
		}
	}
	return undefined;
}

export function understandQuery(
	query: string,
	people: Person[],
	options: { today?: Date; ignore?: SearchPartKind[] } = {}
): UnderstoodQuery {
	const today = options.today ?? new Date();
	const skip = new Set(options.ignore ?? []);
	const trimmed = query.trim();
	if (/^"[^"]+"$/.test(trimmed)) {
		return { topic: trimmed, keywords: trimmed, understood: [], exact: true };
	}

	// Quoted phrases are meant literally, so no rule may read into them.
	const quoted: string[] = [];
	let text = trimmed.replace(/"[^"]+"/g, (phrase) => {
		quoted.push(phrase);
		return ' ';
	});
	const result: Omit<UnderstoodQuery, 'topic' | 'keywords'> = { understood: [], exact: false };
	const note = (kind: SearchPartKind, value: string) => result.understood.push({ kind, value });

	if (!skip.has('date')) {
		for (const rule of dateRules()) {
			const match = text.match(rule.pattern);
			if (!match) continue;
			const [from, to] = rule.range(match, today);
			result.dateFrom = from;
			result.dateTo = to;
			note('date', match[0].trim());
			text = text.replace(match[0], ' ');
			break;
		}
	}

	if (!skip.has('from')) {
		const found =
			takePerson(text, /\b(?:(?:sent|shared|forwarded|mailed) by|from|by)\s+/gi, people, () => true) ??
			takePersonBefore(text, /\s(?:ne|se aaya|se aayi)\b/gi, people);
		if (found) {
			text = found.text;
			result.from = found.addresses;
			note('from', found.typed);
		}
	}

	if (!skip.has('to')) {
		const found =
			takePerson(text, /\bto\s+/gi, people, (before) =>
				// "sent to hr", "mails to devershi"; not "related to leave".
				!/^(related|relating|regarding)$/.test(before.at(-1) ?? '') &&
				before.slice(-2).some((word) => SENDING.test(word))
			) ??
			(/\bbhej/i.test(text) ? takePersonBefore(text, /\sko\b/gi, people) : undefined);
		if (found) {
			text = found.text;
			result.to = found.addresses;
			note('to', found.typed);
		}
	}

	if (!skip.has('type')) {
		for (const type of FILE_TYPES) {
			if (!type.pattern.test(text)) continue;
			(result.extensions ??= []).push(...type.extensions);
			note('type', type.label);
			text = text.replace(type.pattern, ' ');
		}
	}

	if (!skip.has('attachment') && WITH_ATTACHMENT.test(text)) {
		result.hasAttachments = true;
		if (!result.extensions) note('attachment', 'yes');
		text = text.replace(WITH_ATTACHMENT, ' ');
	}

	const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
	const meaningful = text.split(/\s+/).filter((word) => {
		const parts = words(word);
		if (!parts.length) return false;
		// "IT" is a department, "it" is filler.
		return /^\p{Lu}{2,}$/u.test(word) || !parts.every((part) => FILLER.has(part));
	});
	const keywords = clean([...quoted, ...meaningful].join(' '));
	if (!keywords) {
		// With nothing read out either, the words typed are all there is to search for.
		const rest = result.understood.length ? '' : trimmed;
		return { ...result, topic: rest, keywords: rest };
	}
	return { ...result, topic: clean([...quoted, text].join(' ')), keywords };
}

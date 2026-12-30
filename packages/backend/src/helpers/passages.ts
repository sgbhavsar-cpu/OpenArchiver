/**
 * Splits an email into the passages that search by meaning compares a query with.
 */

const PASSAGE_CHARS = 1500;
const MAX_BODY_PASSAGES = 8;
const MAX_FILE_PASSAGES = 20;
const MAX_PASSAGES = 60;

/** Lines that start the quoted copy of an earlier message. */
const QUOTE_START = [
	/^-{2,}\s*Original Message\s*-{2,}/im,
	/^_{20,}\s*$/m,
	/^From:\s.+\r?\n(?:.*\r?\n){0,3}?(?:Sent|Date):\s/im,
	/^On\s.{5,200}(?:\r?\n.{0,200})?wrote:\s*$/im,
];

/** The words the sender added, without the earlier messages quoted below them. */
export function newText(body: string): string {
	let text = body;
	if (/<(?:html|body|div|table|p|br)\b/i.test(text)) {
		text = text
			.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ')
			.replace(/<(?:br|\/p|\/div|\/tr)\b[^>]*>/gi, '\n')
			.replace(/<[^>]+>/g, ' ')
			.replace(/&nbsp;/gi, ' ');
	}
	let end = text.length;
	for (const pattern of QUOTE_START) {
		const found = pattern.exec(text);
		if (found && found.index < end) end = found.index;
	}
	const own = text
		.slice(0, end)
		.split('\n')
		.filter((line) => !/^\s*>/.test(line))
		.join('\n');
	// A forward with a one-line note says little on its own: keep what was forwarded.
	return own.trim().length >= 100 ? own : text;
}

/** Cuts text into pieces of about PASSAGE_CHARS, at a space where there is one. */
function split(text: string, limit: number): string[] {
	const flat = text
		.replace(/https?:\/\/\S{60,}/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	const pieces: string[] = [];
	let start = 0;
	while (start < flat.length && pieces.length < limit) {
		let end = start + PASSAGE_CHARS;
		if (end < flat.length) {
			const space = flat.lastIndexOf(' ', end);
			if (space > start + PASSAGE_CHARS / 2) end = space;
		}
		const piece = flat.slice(start, end).trim().toWellFormed();
		if (piece) pieces.push(piece);
		start = end;
	}
	return pieces;
}

export interface Passage {
	title: string;
	text: string;
}

export function emailPassages(email: {
	subject?: string;
	body?: string;
	attachments?: { filename: string; content: string }[];
}): Passage[] {
	const subject = (email.subject ?? '').trim();
	const body = split(newText(email.body ?? ''), MAX_BODY_PASSAGES);
	const passages: Passage[] = body.map((text) => ({ title: subject, text }));
	if (!passages.length && subject) passages.push({ title: subject, text: subject });

	for (const file of email.attachments ?? []) {
		// Too little text to mean anything: images, and files that were removed.
		if ((file.content ?? '').trim().length < 40) continue;
		for (const text of split(file.content, MAX_FILE_PASSAGES)) {
			passages.push({ title: file.filename, text });
		}
	}
	return passages.slice(0, MAX_PASSAGES);
}

/** EmbeddingGemma is trained with these prompts; other models take the text as it is. */
export function passageInput(model: string, passage: Passage): string {
	return model.includes('embeddinggemma')
		? `title: ${passage.title || 'none'} | text: ${passage.text}`
		: `${passage.title}\n${passage.text}`.trim();
}

export function queryInput(model: string, query: string): string {
	return model.includes('embeddinggemma') ? `task: search result | query: ${query}` : query;
}

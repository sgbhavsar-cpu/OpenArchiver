import type { SearchHit } from '@open-archiver/types';

const PREVIEW_CHARS = 200;

/** Mail that only has an HTML version is indexed with its tags. */
function plainText(body: string): string {
	const text = /<(?:html|body|div|table|p|br|span|h\d)\b/i.test(body)
		? body
				.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
				.replace(/<!--[\s\S]*?-->|<[^>]*>/g, ' ')
				.replace(/&nbsp;/gi, ' ')
				.replace(/&amp;/gi, '&')
		: body;
	return text.replace(/\s+/g, ' ').trim();
}

/**
 * A search hit with only what a result list shows. The full hit carries the whole body and the
 * text of every attachment, too much to send to a phone.
 */
export function briefHit(hit: SearchHit, query: string): SearchHit {
	const { _formatted, _matchesPosition, ...rest } = hit;
	const body = plainText(rest.body ?? '');
	const lower = body.toLowerCase();
	const found = query
		.toLowerCase()
		.split(/\s+/)
		.map((word) => (word.length > 2 ? lower.indexOf(word) : -1))
		.filter((index) => index >= 0);
	const start = found.length ? Math.max(0, Math.min(...found) - 30) : 0;
	return {
		...rest,
		body: (start ? '…' : '') + body.slice(start, start + PREVIEW_CHARS).toWellFormed(),
		attachments: (rest.attachments ?? []).map(({ filename, removed }) => ({
			filename,
			content: '',
			...(removed && { removed }),
		})),
	};
}

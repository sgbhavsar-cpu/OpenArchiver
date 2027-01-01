/** Outlook-style highlighting of the words typed into the search box. */

export type TextSegment = { text: string; match: boolean };

/**
 * Splits a search string into the terms to highlight: quoted phrases stay whole, other words are
 * taken one by one. Single characters and excluded (-word) terms are skipped.
 */
export function parseSearchTerms(query: string | null | undefined): string[] {
	const terms: string[] = [];
	const pattern = /"([^"]+)"|(\S+)/g;
	for (const [, phrase, word] of (query ?? '').matchAll(pattern)) {
		if (word?.startsWith('-')) continue;
		const term = (phrase ?? word).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
		if (term.length > 1) terms.push(term);
	}
	// Longest first, so "johnson" wins over "john" where both match.
	return [...new Set(terms)].sort((a, b) => b.length - a.length);
}

/** Matches a term at the start of a word, which is how the search engine matches prefixes. */
function termPattern(terms: string[]): RegExp | null {
	if (terms.length === 0) return null;
	const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
	return new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})`, 'giu');
}

export function splitByTerms(text: string, terms: string[]): TextSegment[] {
	const pattern = termPattern(terms);
	if (!pattern) return [{ text, match: false }];
	// With one capture group, split() alternates: plain, match, plain, match, ...
	return text
		.split(pattern)
		.map((part, i) => ({ text: part, match: i % 2 === 1 }))
		.filter((segment) => segment.text !== '');
}

/**
 * Wraps every match in a rendered document in <mark> and returns the first one. Works on text
 * nodes only, so no HTML is ever built from the email or the query.
 */
export function highlightDocument(doc: Document, terms: string[]): HTMLElement | null {
	if (terms.length === 0 || !doc.body) return null;

	const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
	const nodes: Text[] = [];
	while (walker.nextNode()) {
		const node = walker.currentNode as Text;
		const parent = node.parentElement?.tagName;
		if (parent !== 'STYLE' && parent !== 'SCRIPT') nodes.push(node);
	}

	let first: HTMLElement | null = null;
	for (const node of nodes) {
		const segments = splitByTerms(node.data, terms);
		if (!segments.some((s) => s.match)) continue;

		const fragment = doc.createDocumentFragment();
		for (const segment of segments) {
			if (!segment.match) {
				fragment.append(segment.text);
				continue;
			}
			const mark = doc.createElement('mark');
			mark.textContent = segment.text;
			mark.style.cssText = 'background:#fde047;color:#000';
			first ??= mark;
			fragment.append(mark);
		}
		node.replaceWith(fragment);
	}
	return first;
}

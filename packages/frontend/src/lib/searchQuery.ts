/**
 * Outlook-style prefixes in the search box: from:chetan subject:"purchase order" has:attachment
 */
const OPERATOR =
	/(^|\s)(from|sender|to|cc|bcc|subject|has|after|before):\s*(?:"([^"]*)"|([^\s"]+))/gi;

export interface ParsedQuery {
	/** What is left to search for as ordinary words. */
	text: string;
	/** Filter parameters the prefixes stand for. */
	filters: Partial<
		Record<'from' | 'to' | 'cc' | 'bcc' | 'subject' | 'hasAttachments' | 'dateFrom' | 'dateTo', string>
	>;
	/** Fields whose value was quoted, so it matches whole words only. */
	exact: string[];
}

export function parseSearchQuery(query: string): ParsedQuery {
	const filters: ParsedQuery['filters'] = {};
	const exact = new Set<string>();
	const text = query.replace(OPERATOR, (all, space, name, quoted, bare) => {
		const value = (quoted ?? bare).trim();
		let key = name.toLowerCase();
		if (!value) return all;

		if (key === 'has') {
			if (!/^attachments?$/i.test(value)) return all;
			filters.hasAttachments = 'true';
		} else if (key === 'after' || key === 'before') {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) return all;
			filters[key === 'after' ? 'dateFrom' : 'dateTo'] = value;
		} else {
			if (key === 'sender') key = 'from';
			const field = key as 'from' | 'to' | 'cc' | 'bcc' | 'subject';
			const previous = filters[field];
			// Several names widen the match; several subject words narrow it.
			filters[field] = previous ? previous + (field === 'subject' ? ' ' : ',') + value : value;
			if (quoted !== undefined) exact.add(field);
		}
		return space;
	});
	return { text: text.replace(/\s+/g, ' ').trim(), filters, exact: [...exact] };
}

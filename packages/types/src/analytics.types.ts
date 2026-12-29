export type EmailArrangement = 'date_desc' | 'date_asc' | 'sender' | 'domain' | 'subject';

/** An empty string is a real value: mail with no sender. */
export interface EmailListFilters {
	sender?: string;
	domain?: string;
	/** yyyy-mm-dd, inclusive. */
	from?: string;
	to?: string;
}

export interface ArchiveAnalytics {
	/** Emails matching the current selection. */
	total: number;
	months: { month: string; count: number }[];
	/** At most 100 of each; the counts say how many there are. */
	domains: { domain: string; count: number }[];
	domainCount: number;
	senders: { sender: string; name: string | null; count: number }[];
	senderCount: number;
}

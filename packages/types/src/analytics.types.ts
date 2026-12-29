export type EmailArrangement = 'date_desc' | 'date_asc' | 'sender' | 'domain' | 'subject' | 'recipient' | 'recipient_domain';

/** An empty string is a real value: mail with no sender. */
export interface EmailListFilters {
	sender?: string;
	domain?: string;
	/** Matches any To, CC or BCC address. */
	recipient?: string;
	recipientDomain?: string;
	/** yyyy-mm-dd, inclusive. */
	from?: string;
	to?: string;
}

/** One email matching the current list, enough to select it or its group. */
export interface SelectableEmail {
	id: string;
	sentAt: Date;
	/** The sender, recipient, domain or subject group it belongs to; absent when arranged by date. */
	key?: string;
	/** The sender or recipient name, or the subject, to head the group with. */
	name?: string | null;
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
	/** Every To, CC and BCC address counts, so these add up to more than the total. */
	recipientDomains: { domain: string; count: number }[];
	recipientDomainCount: number;
	recipients: { recipient: string; name: string | null; count: number }[];
	recipientCount: number;
}

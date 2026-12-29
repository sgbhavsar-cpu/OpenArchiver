export type CleanupRuleField = 'sender' | 'domain' | 'subject' | 'folder';

export interface CleanupRule {
	id: string;
	field: CleanupRuleField;
	value: string;
}

export interface CleanupPreview {
	/** Emails in scope, and how many of them at least one rule matches. */
	total: number;
	matched: number;
	matchedBytes: number;
	onLegalHold: number;
	perRule: (CleanupRule & { matched: number })[];
	sample: { id: string; sender: string; subject: string; sentAt: string }[];
	/** The most frequent senders no rule matches yet. */
	topSenders: { sender: string; count: number }[];
}

export interface CleanupBatchResult {
	deleted: number;
	failed: string[];
	remaining: number;
}

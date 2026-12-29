export const ATTACHMENT_TYPES = [
	'pdf',
	'image',
	'spreadsheet',
	'document',
	'presentation',
	'archive',
	'email',
	'media',
	'text',
	'other',
] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];

export const ATTACHMENT_SORTS = ['size', 'emails', 'newest', 'name'] as const;
export type AttachmentSort = (typeof ATTACHMENT_SORTS)[number];

/** One stored file, however many emails carry it. */
export interface AttachmentFile {
	id: string;
	filename: string;
	type: AttachmentType;
	sizeBytes: number;
	storagePath: string;
	/** Emails carrying the file, among those the caller may see. */
	emails: number;
	/** The newest of those emails. */
	emailId: string;
	subject: string | null;
	sender: string;
	sentAt: string;
	sourceName: string;
}

export interface AttachmentFileList {
	items: AttachmentFile[];
	total: number;
	totalBytes: number;
	page: number;
	pageSize: number;
}

/** The note left on an email after a file was removed from it. */
export interface RemovedAttachment {
	id: string;
	filename: string;
	sizeBytes: number;
	reason: string;
	removedBy: string;
	removedAt: string;
}

/** A removal note with the email it is on, for the list of removed files. */
export interface RemovedFile extends RemovedAttachment {
	emailId: string;
	subject: string | null;
	sender: string;
	sentAt: string;
	sourceName: string;
}

export interface RemovedFileList {
	items: RemovedFile[];
	total: number;
	page: number;
	pageSize: number;
}

/** Where the same content is stored, shown before removing it from all sources. */
export interface AttachmentCopies {
	emails: number;
	sources: { name: string; emails: number }[];
}

export interface SizeCount {
	key: string;
	count: number;
	bytes: number;
}

export interface AttachmentAnalytics {
	emails: number;
	emailsWithAttachments: number;
	files: number;
	bytes: number;
	/** What the files would take if every email kept its own copy. */
	bytesWithoutSharing: number;
	/** Files with identical content held by more than one source, and the space that repeats. */
	repeatedFiles: number;
	repeatedBytes: number;
	types: SizeCount[];
	sizes: SizeCount[];
	years: SizeCount[];
	senders: { sender: string; name: string | null; count: number; bytes: number }[];
	largest: AttachmentFile[];
}

import { count, countDistinct, desc, eq, asc, and, inArray, ne, or, isNull, sql, SQL } from 'drizzle-orm';
import { db } from '../database';
import {
	archivedEmails,
	attachments, removedAttachments,
	emailAttachments,
	ingestionSources,
} from '../database/schema';
import { FilterBuilder } from './FilterBuilder';
import { AuthorizationService } from './AuthorizationService';
import type {
	PaginatedArchivedEmails,
	ArchivedEmail,
	Recipient,
	ThreadEmail,
	ArchiveAnalytics,
	EmailArrangement,
	EmailListFilters,
	SelectableEmail,
} from '@open-archiver/types';
import { StorageService } from './StorageService';
import { SearchService } from './SearchService';
import { IngestionService } from './IngestionService';
import type { Readable } from 'stream';
import { AuditService } from './AuditService';
import { User } from '@open-archiver/types';
import { checkDeletionEnabled } from '../helpers/deletionGuard';
import { RetentionHook } from '../hooks/RetentionHook';
import { logger } from '../config/logger';

interface DbRecipients {
	to: { name: string; address: string }[];
	cc: { name: string; address: string }[];
	bcc: { name: string; address: string }[];
}

// No bound parameters in these: the same expression is used in SELECT and GROUP BY.
const senderKey = sql<string>`lower(coalesce(${archivedEmails.senderEmail}, ''))`;
const domainKey = sql<string>`split_part(lower(coalesce(${archivedEmails.senderEmail}, '')), '@', 2)`;
/** The subject without reply and forward prefixes, so a conversation groups together. */
const subjectKey = sql<string>`btrim(regexp_replace(lower(coalesce(${archivedEmails.subject}, '')), '^\\s*((re|fw|fwd)\\s*:\\s*)+', ''))`;
/** The first recipient: To, else CC, else BCC. A mail to many is listed once, under that one. */
const recipientKey = sql<string>`lower(coalesce(coalesce(${archivedEmails.recipients}->'to'->0, ${archivedEmails.recipients}->'cc'->0, ${archivedEmails.recipients}->'bcc'->0)->>'address', ''))`;
const recipientDomainKey = sql<string>`split_part(${recipientKey}, '@', 2)`;
/** One row for every To, CC and BCC address of an email. */
const everyRecipient = sql`jsonb_array_elements(coalesce(${archivedEmails.recipients}->'to', '[]'::jsonb) || coalesce(${archivedEmails.recipients}->'cc', '[]'::jsonb) || coalesce(${archivedEmails.recipients}->'bcc', '[]'::jsonb)) as r(entry)`;
const addressKey = sql<string>`lower(coalesce(r.entry->>'address', ''))`;
const addressDomainKey = sql<string>`split_part(lower(coalesce(r.entry->>'address', '')), '@', 2)`;
const monthKey = sql<string>`to_char(${archivedEmails.sentAt} at time zone 'UTC', 'YYYY-MM')`;

const GROUP_KEYS: Partial<Record<EmailArrangement, SQL<string>>> = {
	sender: senderKey,
	domain: domainKey,
	subject: subjectKey,
	recipient: recipientKey,
	recipient_domain: recipientDomainKey,
};

function listOrder(arrange: EmailArrangement): SQL[] {
	const groupKey = GROUP_KEYS[arrange];
	return [
		...(groupKey ? [asc(groupKey)] : []),
		arrange === 'date_asc' ? asc(archivedEmails.sentAt) : desc(archivedEmails.sentAt),
		// Ties must not move between pages.
		asc(archivedEmails.id),
	];
}

/** Exact folder path; '' means emails with no folder; undefined means every folder. */
function folderCondition(folder?: string): SQL | undefined {
	if (folder === undefined) return undefined;
	if (folder === '') return or(isNull(archivedEmails.path), eq(archivedEmails.path, ''));
	return eq(archivedEmails.path, folder);
}

/** Sender, recipient, domain and date-range conditions. Dates are whole UTC days, both ends included. */
export function listConditions({
	sender,
	domain,
	recipient,
	recipientDomain,
	from,
	to,
}: EmailListFilters): (SQL | undefined)[] {
	return [
		recipient === undefined
			? undefined
			: sql`exists (select 1 from ${everyRecipient} where ${addressKey} = ${recipient.toLowerCase()})`,
		recipientDomain === undefined
			? undefined
			: sql`exists (select 1 from ${everyRecipient} where ${addressDomainKey} = ${recipientDomain.toLowerCase()})`,
		sender === undefined ? undefined : sql`${senderKey} = ${sender.toLowerCase()}`,
		domain === undefined ? undefined : sql`${domainKey} = ${domain.toLowerCase()}`,
		from ? sql`${archivedEmails.sentAt} >= ${`${from}T00:00:00Z`}::timestamptz` : undefined,
		to
			? sql`${archivedEmails.sentAt} < ${`${to}T00:00:00Z`}::timestamptz + interval '1 day'`
			: undefined,
	];
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		stream.on('data', (chunk) => chunks.push(chunk));
		stream.on('error', reject);
		stream.on('end', () => resolve(Buffer.concat(chunks)));
	});
}

export class ArchivedEmailService {
	private static auditService = new AuditService();
	private static mapRecipients(dbRecipients: unknown): Recipient[] {
		const { to = [], cc = [], bcc = [] } = dbRecipients as DbRecipients;

		const allRecipients = [...to, ...cc, ...bcc];

		return allRecipients.map((r) => ({
			name: r.name,
			email: r.address,
		}));
	}

	/** Every email the list matches, across all pages, in list order. */
	public static async getSelection(
		ingestionSourceId: string,
		userId: string,
		folder?: string,
		arrange: EmailArrangement = 'date_desc',
		filters: EmailListFilters = {}
	): Promise<SelectableEmail[]> {
		const { drizzleFilter } = await FilterBuilder.create(userId, 'archive', 'read');
		const groupIds = await IngestionService.findGroupSourceIds(ingestionSourceId);
		const sourceFilter = IngestionService.groupScopeFilter(groupIds);
		const folderFilter = folderCondition(folder);
		const groupKey = GROUP_KEYS[arrange];
		const name =
			arrange === 'sender'
				? sql<string | null>`${archivedEmails.senderName}`
				: arrange === 'recipient'
					? sql<string | null>`coalesce(${archivedEmails.recipients}->'to'->0, ${archivedEmails.recipients}->'cc'->0, ${archivedEmails.recipients}->'bcc'->0)->>'name'`
					: arrange === 'subject'
						? sql<string | null>`${archivedEmails.subject}`
						: undefined;

		return db
			.select({
				id: archivedEmails.id,
				sentAt: archivedEmails.sentAt,
				...(groupKey ? { key: groupKey } : {}),
				...(name ? { name } : {}),
			})
			.from(archivedEmails)
			.leftJoin(ingestionSources, eq(archivedEmails.ingestionSourceId, ingestionSources.id))
			.where(and(sourceFilter, drizzleFilter, folderFilter, ...listConditions(filters)))
			.orderBy(...listOrder(arrange));
	}

	public static async getArchivedEmails(
		ingestionSourceId: string,
		page: number,
		limit: number,
		userId: string,
		/** Exact folder path; '' means emails with no folder; omitted means every folder. */
		folder?: string,
		arrange: EmailArrangement = 'date_desc',
		filters: EmailListFilters = {}
	): Promise<PaginatedArchivedEmails> {
		const offset = (page - 1) * limit;
		const { drizzleFilter } = await FilterBuilder.create(userId, 'archive', 'read');

		// Expand to the full merge group so emails from children appear when browsing a root source
		const groupIds = await IngestionService.findGroupSourceIds(ingestionSourceId);
		const sourceFilter = IngestionService.groupScopeFilter(groupIds);
		const folderFilter = folderCondition(folder);
		const where = and(sourceFilter, drizzleFilter, folderFilter, ...listConditions(filters));
		const groupKey = GROUP_KEYS[arrange];

		const countQuery = db
			.select({
				count: count(archivedEmails.id),
			})
			.from(archivedEmails)
			.leftJoin(ingestionSources, eq(archivedEmails.ingestionSourceId, ingestionSources.id));

		if (where) {
			countQuery.where(where);
		}

		const [total] = await countQuery;

		const itemsQuery = db
			.select()
			.from(archivedEmails)
			.leftJoin(ingestionSources, eq(archivedEmails.ingestionSourceId, ingestionSources.id))
			.orderBy(...listOrder(arrange))
			.limit(limit)
			.offset(offset);

		if (where) {
			itemsQuery.where(where);
		}

		const results = await itemsQuery;
		const items = results.map((r) => r.archived_emails);

		// Full size of each group shown, which may run over more than this page.
		let groupCounts: Record<string, number> | undefined;
		if (groupKey && items.length) {
			const ids = items.map((item) => item.id);
			const onPage = db
				.select({ key: groupKey })
				.from(archivedEmails)
				.where(inArray(archivedEmails.id, ids));
			const rows = await db
				.select({ key: groupKey, count: count(archivedEmails.id) })
				.from(archivedEmails)
				.leftJoin(
					ingestionSources,
					eq(archivedEmails.ingestionSourceId, ingestionSources.id)
				)
				.where(and(where, sql`${groupKey} in ${onPage}`))
				.groupBy(groupKey);
			groupCounts = Object.fromEntries(rows.map((row) => [row.key, row.count]));
		}

		return {
			items: items.map((item) => ({
				...item,
				recipients: this.mapRecipients(item.recipients),
				tags: (item.tags as string[] | null) || null,
				path: item.path || null,
			})),
			total: total.count,
			page,
			limit,
			groupCounts,
		};
	}

	/**
	 * Folder paths of a source with their email counts, limited to what the user may read.
	 */
	public static async getFolders(
		ingestionSourceId: string,
		userId: string
	): Promise<{ path: string; count: number }[]> {
		const { drizzleFilter } = await FilterBuilder.create(userId, 'archive', 'read');
		const groupIds = await IngestionService.findGroupSourceIds(ingestionSourceId);

		const rows = await db
			.select({ path: archivedEmails.path, count: count(archivedEmails.id) })
			.from(archivedEmails)
			.leftJoin(ingestionSources, eq(archivedEmails.ingestionSourceId, ingestionSources.id))
			.where(and(IngestionService.groupScopeFilter(groupIds), drizzleFilter))
			.groupBy(archivedEmails.path);

		return rows.map((row) => ({ path: row.path ?? '', count: row.count }));
	}

	/**
	 * Counts by month, sender domain and sender for one source. The month list ignores the date
	 * range and the domain list ignores the chosen domain, so both stay usable for switching.
	 */
	public static async getAnalytics(
		ingestionSourceId: string,
		userId: string,
		{ domain, recipientDomain, from, to }: EmailListFilters
	): Promise<ArchiveAnalytics> {
		const { drizzleFilter } = await FilterBuilder.create(userId, 'archive', 'read');
		const groupIds = await IngestionService.findGroupSourceIds(ingestionSourceId);
		const scope = and(IngestionService.groupScopeFilter(groupIds), drizzleFilter);
		const join = eq(archivedEmails.ingestionSourceId, ingestionSources.id);
		const n = count(archivedEmails.id);
		const countWhere = async (filters: EmailListFilters) => {
			const [row] = await db
				.select({ n })
				.from(archivedEmails)
				.leftJoin(ingestionSources, join)
				.where(and(scope, ...listConditions(filters)));
			return row.n;
		};

		const months = await db
			.select({ month: monthKey, count: n })
			.from(archivedEmails)
			.leftJoin(ingestionSources, join)
			.where(and(scope, ...listConditions({ domain, recipientDomain })))
			.groupBy(monthKey)
			.orderBy(asc(monthKey));
		const domains = await db
			.select({ domain: domainKey, count: n })
			.from(archivedEmails)
			.leftJoin(ingestionSources, join)
			.where(and(scope, ...listConditions({ from, to, recipientDomain })))
			.groupBy(domainKey)
			.orderBy(desc(n), asc(domainKey));
		const senders = await db
			.select({
				sender: senderKey,
				name: sql<string | null>`max(${archivedEmails.senderName})`,
				count: n,
			})
			.from(archivedEmails)
			.leftJoin(ingestionSources, join)
			.where(and(scope, ...listConditions({ domain, from, to, recipientDomain })))
			.groupBy(senderKey)
			.orderBy(desc(n), asc(senderKey));
		// An email counts once for each address or domain, however often it appears on it.
		const emails = countDistinct(archivedEmails.id);
		const recipientDomains = await db
			.select({ domain: addressDomainKey, count: emails })
			.from(archivedEmails)
			.leftJoin(ingestionSources, join)
			.innerJoin(everyRecipient, sql`true`)
			.where(and(scope, ...listConditions({ domain, from, to })))
			.groupBy(addressDomainKey)
			.orderBy(desc(emails), asc(addressDomainKey));
		const recipients = await db
			.select({
				recipient: addressKey,
				name: sql<string | null>`max(r.entry->>'name')`,
				count: emails,
			})
			.from(archivedEmails)
			.leftJoin(ingestionSources, join)
			.innerJoin(everyRecipient, sql`true`)
			.where(
				and(
					scope,
					...listConditions({ domain, from, to }),
					recipientDomain === undefined
						? undefined
						: sql`${addressDomainKey} = ${recipientDomain.toLowerCase()}`
				)
			)
			.groupBy(addressKey)
			.orderBy(desc(emails), asc(addressKey));

		return {
			total: await countWhere({ domain, recipientDomain, from, to }),
			months,
			domains: domains.slice(0, 100),
			domainCount: domains.length,
			senders: senders.slice(0, 100),
			senderCount: senders.length,
			recipientDomains: recipientDomains.slice(0, 100),
			recipientDomainCount: recipientDomains.length,
			recipients: recipients.slice(0, 100),
			recipientCount: recipients.length,
		};
	}

	/**
	 * The stored row plus its source, for permission checks that need the record itself rather
	 * than the resource type.
	 */
	public static async findRowById(emailId: string) {
		return db.query.archivedEmails.findFirst({
			where: eq(archivedEmails.id, emailId),
			with: {
				ingestionSource: true,
			},
		});
	}

	/**
	 * Whether a file in the storage layer belongs to an email the user is allowed to read.
	 *
	 * The download endpoint takes a raw storage path, so the path has to be resolved back to a
	 * record before the archive policy can be applied to it. Attachments are stored once and
	 * shared by every message carrying the same bytes, so access is granted when *any* referencing
	 * email is visible to the user.
	 */
	public static async canAccessStoragePath(
		storagePath: string,
		userId: string
	): Promise<boolean> {
		const { drizzleFilter } = await FilterBuilder.create(userId, 'archive', 'read');

		const [email] = await db
			.select({ id: archivedEmails.id })
			.from(archivedEmails)
			.leftJoin(ingestionSources, eq(archivedEmails.ingestionSourceId, ingestionSources.id))
			.where(and(eq(archivedEmails.storagePath, storagePath), drizzleFilter))
			.limit(1);

		if (email) {
			return true;
		}

		// Resolved in two steps on purpose: `attachments` also has an `ingestion_source_id`
		// column, and the permission filter names its columns unqualified, so joining that table
		// into the filtered query would make the reference ambiguous.
		const [attachment] = await db
			.select({ id: attachments.id })
			.from(attachments)
			.where(eq(attachments.storagePath, storagePath))
			.limit(1);

		if (!attachment) {
			return false;
		}

		const [carrier] = await db
			.select({ id: archivedEmails.id })
			.from(archivedEmails)
			.innerJoin(emailAttachments, eq(emailAttachments.emailId, archivedEmails.id))
			.leftJoin(ingestionSources, eq(archivedEmails.ingestionSourceId, ingestionSources.id))
			.where(and(eq(emailAttachments.attachmentId, attachment.id), drizzleFilter))
			.limit(1);

		return Boolean(carrier);
	}

	public static async getArchivedEmailById(
		emailId: string,
		userId: string,
		actor: User,
		actorIp: string
	): Promise<ArchivedEmail | null> {
		const email = await this.findRowById(emailId);

		if (!email) {
			return null;
		}

		const authorizationService = new AuthorizationService();
		const canRead = await authorizationService.can(userId, 'read', 'archive', email);

		if (!canRead) {
			return null;
		}

		await this.auditService.createAuditLog({
			actorIdentifier: actor.id,
			actionType: 'READ',
			targetType: 'ArchivedEmail',
			targetId: emailId,
			actorIp,
			details: {},
		});

		let threadEmails: ThreadEmail[] = [];

		// Expand thread query to the full merge group so threads can span across merged sources
		if (email.threadId) {
			const groupIds = await IngestionService.findGroupSourceIds(email.ingestionSourceId);
			const sourceFilter = IngestionService.groupScopeFilter(groupIds);
			threadEmails = await db.query.archivedEmails.findMany({
				where: and(eq(archivedEmails.threadId, email.threadId), sourceFilter),
				orderBy: [asc(archivedEmails.sentAt)],
				columns: {
					id: true,
					subject: true,
					sentAt: true,
					senderName: true,
					senderEmail: true,
				},
			});
		}

		const storage = new StorageService();
		const rawStream = await storage.get(email.storagePath);
		const raw = await streamToBuffer(rawStream as Readable);

		const mappedEmail = {
			...email,
			// Trim the joined ingestion source to just id + name; the full row carries
			// encrypted credentials that must never be sent to the client.
			ingestionSource: email.ingestionSource
				? { id: email.ingestionSource.id, name: email.ingestionSource.name }
				: null,
			recipients: this.mapRecipients(email.recipients),
			raw,
			thread: threadEmails,
			tags: (email.tags as string[] | null) || null,
			path: email.path || null,
		};

		const removed = await db
			.select()
			.from(removedAttachments)
			.where(eq(removedAttachments.emailId, emailId))
			.orderBy(asc(removedAttachments.filename));
		Object.assign(mappedEmail, {
			removedAttachments: removed.map((r) => ({
				id: r.id,
				filename: r.filename,
				sizeBytes: r.sizeBytes,
				reason: r.reason,
				removedBy: r.removedBy,
				removedAt: r.removedAt.toISOString(),
			})),
		});

		if (email.hasAttachments) {
			const emailAttachmentsResult = await db
				.select({
					id: attachments.id,
					filename: attachments.filename,
					mimeType: attachments.mimeType,
					sizeBytes: attachments.sizeBytes,
					storagePath: attachments.storagePath,
				})
				.from(emailAttachments)
				.innerJoin(attachments, eq(emailAttachments.attachmentId, attachments.id))
				.where(eq(emailAttachments.emailId, emailId));

			// const attachmentsWithRaw = await Promise.all(
			//     emailAttachmentsResult.map(async (attachment) => {
			//         const rawStream = await storage.get(attachment.storagePath);
			//         const raw = await streamToBuffer(rawStream as Readable);
			//         return { ...attachment, raw };
			//     })
			// );

			return {
				...mappedEmail,
				attachments: emailAttachmentsResult,
			};
		}

		return mappedEmail;
	}

	public static async deleteArchivedEmail(
		emailId: string,
		actor: User,
		actorIp: string,
		options: {
			systemDelete?: boolean;
			/**
			 * Human-readable name of the retention rule that triggered deletion
			 */
			governingRule?: string;
			/** The caller has already removed this email from the search index, and seen it done. */
			alreadyUnindexed?: boolean;
		} = {}
	): Promise<void> {
		checkDeletionEnabled({ allowSystemDelete: options.systemDelete });

		const canDelete = await RetentionHook.canDelete(emailId);
		if (!canDelete) {
			throw new Error('Deletion blocked by retention policy (Legal Hold or similar).');
		}

		const [email] = await db
			.select()
			.from(archivedEmails)
			.where(eq(archivedEmails.id, emailId));

		if (!email) {
			throw new Error('Archived email not found');
		}

		const storage = new StorageService();

		// Load and handle attachments before deleting the email itself
		if (email.hasAttachments) {
			const attachmentsForEmail = await db
				.select({
					attachmentId: attachments.id,
					storagePath: attachments.storagePath,
				})
				.from(emailAttachments)
				.innerJoin(attachments, eq(emailAttachments.attachmentId, attachments.id))
				.where(eq(emailAttachments.emailId, emailId));

			try {
				for (const attachment of attachmentsForEmail) {
					// Delete the link between this email and the attachment record.
					await db
						.delete(emailAttachments)
						.where(
							and(
								eq(emailAttachments.emailId, emailId),
								eq(emailAttachments.attachmentId, attachment.attachmentId)
							)
						);

					// Check if any other emails are linked to this attachment record.
					const [recordRefCount] = await db
						.select({ count: count() })
						.from(emailAttachments)
						.where(eq(emailAttachments.attachmentId, attachment.attachmentId));

					// If no other emails are linked to this record, it's safe to delete it and the file.
					if (recordRefCount.count === 0) {
						await storage.delete(attachment.storagePath);
						await db
							.delete(attachments)
							.where(eq(attachments.id, attachment.attachmentId));
					}
				}
			} catch (error) {
				logger.error(
					{
						emailId,
						error: error instanceof Error ? error.message : String(error),
					},
					'Failed to delete email attachments'
				);
				throw new Error('Failed to delete email attachments');
			}
		}

		// Only delete the physical EML file if no other archived_emails row shares
		// the same storagePath. Multiple rows can point to the same file when
		// per-mailbox archiving creates shared-file reference rows.
		const [emlRefCount] = await db
			.select({ count: count() })
			.from(archivedEmails)
			.where(
				and(
					eq(archivedEmails.storagePath, email.storagePath),
					ne(archivedEmails.id, emailId)
				)
			);

		if (emlRefCount.count === 0) {
			await storage.delete(email.storagePath);
		}

		// Confirmed before the row goes, rather than only enqueued. Once the row is deleted nothing
		// can rebuild this document or even name it, so a delete task that fails afterwards strands
		// it in the index and search offers a result that cannot be opened (#446). Throwing here
		// leaves the email intact and the operation repeatable.
		if (!options.alreadyUnindexed) {
			const searchService = new SearchService();
			const deletionTask = await searchService.deleteDocuments('emails', [emailId]);
			await searchService.waitForTask(deletionTask.taskUid);
		}

		await db.delete(archivedEmails).where(eq(archivedEmails.id, emailId));

		// Build audit details: system-initiated deletions carry retention context
		// for GoBD compliance; manual deletions record only the reason.
		const auditDetails: Record<string, unknown> = {
			reason: options.systemDelete ? 'RetentionExpiration' : 'ManualDeletion',
		};
		if (options.systemDelete && options.governingRule) {
			auditDetails.governingRule = options.governingRule;
		}

		await this.auditService.createAuditLog({
			actorIdentifier: actor.id,
			actionType: 'DELETE',
			targetType: 'ArchivedEmail',
			targetId: emailId,
			actorIp,
			details: auditDetails,
		});
	}
}

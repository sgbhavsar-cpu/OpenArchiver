import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type {
	AttachmentAnalytics,
	AttachmentCopies,
	AttachmentFile,
	AttachmentFileList,
	AttachmentSort,
	AttachmentType,
	EmailDocument,
	EmailListFilters,
	RemovedFileList,
	SizeCount,
	User,
} from '@open-archiver/types';
import { db } from '../database';
import {
	archivedEmails,
	attachments,
	emailAttachments,
	ingestionSources,
	removedAttachments,
} from '../database/schema';
import { checkDeletionEnabled } from '../helpers/deletionGuard';
import { RetentionHook } from '../hooks/RetentionHook';
import { indexingQueue } from '../jobs/queues';
import { logger } from '../config/logger';
import { FilterBuilder } from './FilterBuilder';
import { IngestionService } from './IngestionService';
import { listConditions } from './ArchivedEmailService';
import { StorageService } from './StorageService';
import { AuditService } from './AuditService';
import { SearchService } from './SearchService';
import { SemanticService } from './SemanticService';
import { inClause } from '../helpers/meiliFilter';

/** Images under this size are mostly signature logos and tracking pixels. */
const SMALL_IMAGE_BYTES = 50 * 1024;

const extension = sql`lower(substring(a.filename from '\\.([^.]+)$'))`;
const typeOf = sql`case
	when ${extension} = 'pdf' then 'pdf'
	when ${extension} in ('png','jpg','jpeg','gif','bmp','tif','tiff','webp','heic','svg','emz','wmz') then 'image'
	when ${extension} in ('xls','xlsx','xlsm','xlsb','csv','ods') then 'spreadsheet'
	when ${extension} in ('doc','docx','docm','rtf','odt') then 'document'
	when ${extension} in ('ppt','pptx','pps','ppsx','odp') then 'presentation'
	when ${extension} in ('zip','rar','7z','gz','tar','iso') then 'archive'
	when ${extension} in ('eml','msg') or a.mime_type = 'message/rfc822' then 'email'
	when ${extension} in ('mp3','mp4','wav','avi','mov','mkv','m4a','wmv') then 'media'
	when ${extension} in ('txt','log','xml','json','htm','html','ics','vcf') then 'text'
	else 'other' end`;

export interface AttachmentQuery extends EmailListFilters {
	sourceId?: string;
	q?: string;
	type?: AttachmentType;
	minSize?: number;
	maxSize?: number;
	hideSmallImages?: boolean;
	sort?: AttachmentSort;
	page?: number;
}

/**
 * The emails the caller may see, narrowed by the filters, as a named subquery. The permission
 * filter names its columns unqualified, so it has to be applied before attachments are joined.
 */
async function visibleEmails(
	userId: string,
	sourceId: string | undefined,
	filters: EmailListFilters
) {
	const { drizzleFilter } = await FilterBuilder.create(userId, 'archive', 'read');
	const scope = sourceId
		? IngestionService.groupScopeFilter(await IngestionService.findGroupSourceIds(sourceId))
		: undefined;
	// Returned as SQL: a query builder is thenable, so returning it from here would run it.
	const query = db
		.select({
			id: archivedEmails.id,
			sentAt: sql`${archivedEmails.sentAt}`.as('sent_at'),
			sender: sql`lower(${archivedEmails.senderEmail})`.as('sender'),
			senderName: sql`${archivedEmails.senderName}`.as('sender_name'),
			subject: sql`${archivedEmails.subject}`.as('subject'),
			sourceName: sql`${ingestionSources.name}`.as('source_name'),
		})
		.from(archivedEmails)
		.leftJoin(ingestionSources, eq(archivedEmails.ingestionSourceId, ingestionSources.id))
		.where(and(scope, drizzleFilter, ...listConditions(filters)));
	return query.getSQL();
}

/** One row per stored file carried by a visible email, described by its newest such email. */
function filesOf(visible: SQL): SQL {
	return sql`select a.id, a.filename, a.size_bytes as size, a.storage_path, a.content_hash_sha256 as hash,
			${typeOf} as type,
			count(*)::int as emails,
			(array_agg(v.id order by v.sent_at desc))[1] as email_id,
			(array_agg(v.subject order by v.sent_at desc))[1] as subject,
			(array_agg(v.sender order by v.sent_at desc))[1] as sender,
			(array_agg(v.sender_name order by v.sent_at desc))[1] as sender_name,
			(array_agg(v.source_name order by v.sent_at desc))[1] as source_name,
			max(v.sent_at) as sent_at,
			string_agg(concat_ws(' ', v.sender, v.sender_name, v.subject), ' ') as words
		from attachments a
		join email_attachments ea on ea.attachment_id = a.id
		join (${visible}) as v on v.id = ea.email_id
		group by a.id`;
}

type Row = Record<string, any>;
const rowsOf = async (query: SQL): Promise<Row[]> =>
	Array.from((await db.execute(query)) as unknown as Iterable<Row>);

const toFile = (row: Row): AttachmentFile => ({
	id: row.id,
	filename: row.filename,
	type: row.type,
	sizeBytes: Number(row.size),
	storagePath: row.storage_path,
	emails: row.emails,
	emailId: row.email_id,
	subject: row.subject,
	sender: row.sender,
	sentAt: new Date(row.sent_at).toISOString(),
	sourceName: row.source_name,
});

const toSizeCount = (row: Row): SizeCount => ({
	key: String(row.key),
	count: Number(row.count),
	bytes: Number(row.bytes),
});

export class AttachmentService {
	public static readonly PAGE_SIZE = 100;

	public static async list(userId: string, query: AttachmentQuery): Promise<AttachmentFileList> {
		const { sourceId, q, type, minSize, maxSize, hideSmallImages, sort = 'size' } = query;
		const page = Math.max(1, query.page ?? 1);
		const visible = await visibleEmails(userId, sourceId, query);

		const like = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
		const where = [
			like ? sql`(filename ilike ${like} or words ilike ${like})` : undefined,
			type ? sql`type = ${type}` : undefined,
			minSize ? sql`size >= ${minSize}` : undefined,
			maxSize ? sql`size < ${maxSize}` : undefined,
			hideSmallImages ? sql`not (type = 'image' and size < ${SMALL_IMAGE_BYTES})` : undefined,
		].filter((c): c is SQL => c !== undefined);
		const filtered = sql`with files as (${filesOf(visible)})
			select * from files ${where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``}`;

		const order = {
			size: sql`size desc`,
			emails: sql`emails desc, size desc`,
			newest: sql`sent_at desc`,
			name: sql`lower(filename)`,
		}[sort];

		const [[totals], rows] = await Promise.all([
			rowsOf(
				sql`select count(*) as total, coalesce(sum(size), 0) as bytes from (${filtered}) as f`
			),
			rowsOf(sql`${filtered} order by ${order}, id
				limit ${this.PAGE_SIZE} offset ${(page - 1) * this.PAGE_SIZE}`),
		]);
		return {
			items: rows.map(toFile),
			total: Number(totals.total),
			totalBytes: Number(totals.bytes),
			page,
			pageSize: this.PAGE_SIZE,
		};
	}

	public static async analytics(
		userId: string,
		sourceId: string,
		filters: EmailListFilters
	): Promise<AttachmentAnalytics> {
		const visible = await visibleEmails(userId, sourceId, filters);
		const files = sql`with files as (${filesOf(visible)})`;
		const sum = sql`count(*) as count, coalesce(sum(size), 0) as bytes`;

		const [totals, emails, repeated, types, sizes, years, senders, largest] = await Promise.all(
			[
				rowsOf(
					sql`${files} select ${sum}, coalesce(sum(size * emails), 0) as unshared from files`
				),
				rowsOf(sql`select count(distinct v.id) as total, count(distinct ea.email_id) as with_files
				from (${visible}) as v left join email_attachments ea on ea.email_id = v.id`),
				rowsOf(sql`${files} select count(*) as count, coalesce(sum((copies - 1) * size), 0) as bytes
				from (select count(*) as copies, max(size) as size from files group by hash having count(*) > 1) as r`),
				rowsOf(
					sql`${files} select type as key, ${sum} from files group by type order by bytes desc`
				),
				rowsOf(sql`${files} select case
					when size < 102400 then '0'
					when size < 1048576 then '1'
					when size < 5242880 then '2'
					when size < 10485760 then '3'
					else '4' end as key, ${sum}
				from files group by 1 order by 1`),
				rowsOf(sql`${files} select to_char(sent_at at time zone 'UTC', 'YYYY') as key, ${sum}
				from files group by 1 order by 1`),
				// A file counts once for each sender who sent it.
				rowsOf(sql`select sender, max(sender_name) as name, count(*) as count, sum(size) as bytes
				from (select v.sender, max(v.sender_name) as sender_name, a.id, a.size_bytes as size
					from attachments a
					join email_attachments ea on ea.attachment_id = a.id
					join (${visible}) as v on v.id = ea.email_id
					group by v.sender, a.id) as s
				group by sender order by bytes desc limit 15`),
				rowsOf(sql`${files} select * from files order by size desc, id limit 10`),
			]
		);

		return {
			emails: Number(emails[0].total),
			emailsWithAttachments: Number(emails[0].with_files),
			files: Number(totals[0].count),
			bytes: Number(totals[0].bytes),
			bytesWithoutSharing: Number(totals[0].unshared),
			repeatedFiles: Number(repeated[0].count),
			repeatedBytes: Number(repeated[0].bytes),
			types: types.map(toSizeCount),
			sizes: sizes.map(toSizeCount),
			years: years.map(toSizeCount),
			senders: senders.map((row) => ({
				sender: row.sender,
				name: row.name,
				count: Number(row.count),
				bytes: Number(row.bytes),
			})),
			largest: largest.map(toFile),
		};
	}

	/** Where the same content is stored. */
	public static async copies(id: string): Promise<AttachmentCopies | null> {
		const [file] = await db.select().from(attachments).where(eq(attachments.id, id));
		if (!file) return null;
		const rows = await rowsOf(sql`select s.name, count(distinct ea.email_id)::int as emails
			from attachments a
			join email_attachments ea on ea.attachment_id = a.id
			join archived_emails e on e.id = ea.email_id
			join ingestion_sources s on s.id = e.ingestion_source_id
			where a.content_hash_sha256 = ${file.contentHashSha256}
			group by s.id order by s.name`);
		return {
			emails: rows.reduce((total, row) => total + row.emails, 0),
			sources: rows.map((row) => ({ name: row.name, emails: row.emails })),
		};
	}

	/** The files removed from emails the caller may see, newest removal first. */
	public static async listRemoved(
		userId: string,
		query: AttachmentQuery
	): Promise<RemovedFileList> {
		const page = Math.max(1, query.page ?? 1);
		const visible = await visibleEmails(userId, query.sourceId, query);
		const like = query.q ? `%${query.q.replace(/[\\%_]/g, '\\$&')}%` : undefined;
		const from = sql`from removed_attachments r join (${visible}) as v on v.id = r.email_id
			${
				like
					? sql`where concat_ws(' ', r.filename, r.reason, v.sender, v.sender_name, v.subject) ilike ${like}`
					: sql``
			}`;
		const [[totals], rows] = await Promise.all([
			rowsOf(sql`select count(*) as total ${from}`),
			rowsOf(sql`select r.*, v.sender, v.subject, v.sent_at, v.source_name ${from}
				order by r.removed_at desc, r.id
				limit ${this.PAGE_SIZE} offset ${(page - 1) * this.PAGE_SIZE}`),
		]);
		return {
			items: rows.map((row) => ({
				id: row.id,
				filename: row.filename,
				sizeBytes: Number(row.size_bytes),
				reason: row.reason,
				removedBy: row.removed_by,
				removedAt: new Date(row.removed_at).toISOString(),
				emailId: row.email_id,
				subject: row.subject,
				sender: row.sender,
				sentAt: new Date(row.sent_at).toISOString(),
				sourceName: row.source_name,
			})),
			total: Number(totals.total),
			page,
			pageSize: this.PAGE_SIZE,
		};
	}

	/**
	 * Takes the file's text out of the search documents, before the removal is reported done. The
	 * name stays, marked as removed, so the email can still be found by it. Edited in place rather
	 * than re-indexed by a queued job: with two removals from one email in quick succession, the
	 * older job could finish last and put the removed text back.
	 */
	private static async removeFromIndex(emailIds: string[], filenames: string[]): Promise<void> {
		const search = new SearchService();
		const gone = new Set(filenames);
		for (let i = 0; i < emailIds.length; i += 500) {
			const ids = emailIds.slice(i, i + 500);
			const rebuild = new Set<string>();
			try {
				const { hits } = await search.search<EmailDocument>('emails', '', {
					filter: inClause('id', ids),
					attributesToRetrieve: ['id', 'attachments'],
					limit: ids.length,
				});
				const linked = await db
					.select({ emailId: emailAttachments.emailId, filename: attachments.filename })
					.from(emailAttachments)
					.innerJoin(attachments, eq(emailAttachments.attachmentId, attachments.id))
					.where(inArray(emailAttachments.emailId, ids));
				const updates = [];
				for (const hit of hits) {
					const kept = linked.filter((l) => l.emailId === hit.id);
					// Another file of the same name stays: the document cannot be edited by
					// name, so it is built again from what is still linked.
					if (kept.some((l) => gone.has(l.filename))) {
						rebuild.add(hit.id);
						continue;
					}
					updates.push({
						id: hit.id,
						attachments: (hit.attachments ?? []).map((a) =>
							gone.has(a.filename)
								? { filename: a.filename, content: '', removed: true }
								: a
						),
						hasAttachments: kept.length > 0,
						// The vectors still describe the removed text.
						_vectors: { default: null },
					});
				}
				if (updates.length) {
					const task = await search.updateDocuments('emails', updates);
					await search.waitForTask(task.taskUid);
				}
			} catch (error) {
				logger.error({ error }, 'Could not edit the search documents; re-indexing instead');
				ids.forEach((id) => rebuild.add(id));
			}
			await SemanticService.forget(ids);
			if (rebuild.size) {
				await db
					.update(archivedEmails)
					.set({ isIndexed: false, indexAttempts: 0 })
					.where(inArray(archivedEmails.id, [...rebuild]));
				await indexingQueue.add('index-email-batch', {
					emails: [...rebuild].map((archivedEmailId) => ({ archivedEmailId })),
				});
			}
		}
	}

	/**
	 * Deletes a file from every email that carries it, leaving a note on each. With `allSources`
	 * every stored copy of the same content goes, whatever it is named. The emails stay.
	 * Returns how many emails lost it, or null when there is no such file.
	 */
	public static async remove(
		id: string,
		actor: User,
		actorIp: string,
		reason: string,
		allSources = false
	): Promise<number | null> {
		checkDeletionEnabled();
		const [file] = await db.select().from(attachments).where(eq(attachments.id, id));
		if (!file) return null;

		const files = allSources
			? await db
					.select()
					.from(attachments)
					.where(eq(attachments.contentHashSha256, file.contentHashSha256))
			: [file];
		const fileIds = files.map((f) => f.id);
		const links = await db
			.select({
				emailId: emailAttachments.emailId,
				attachmentId: emailAttachments.attachmentId,
			})
			.from(emailAttachments)
			.where(inArray(emailAttachments.attachmentId, fileIds));
		const emailIds = [...new Set(links.map((link) => link.emailId))];
		for (const emailId of emailIds) {
			if (!(await RetentionHook.canDelete(emailId))) {
				throw new Error('Deletion blocked by retention policy (Legal Hold or similar).');
			}
		}

		const byId = new Map(files.map((f) => [f.id, f]));
		await db.transaction(async (tx) => {
			for (let i = 0; i < links.length; i += 500) {
				await tx.insert(removedAttachments).values(
					links.slice(i, i + 500).map((link) => {
						const gone = byId.get(link.attachmentId)!;
						return {
							emailId: link.emailId,
							filename: gone.filename,
							sizeBytes: gone.sizeBytes,
							contentHashSha256: gone.contentHashSha256,
							reason,
							removedBy: actor.email,
						};
					})
				);
			}
			await tx
				.delete(emailAttachments)
				.where(inArray(emailAttachments.attachmentId, fileIds));
			await tx.delete(attachments).where(inArray(attachments.id, fileIds));
			for (const emailId of emailIds) {
				await tx.execute(sql`update archived_emails set
					has_attachments = exists (select 1 from email_attachments where email_id = ${emailId})
					where id = ${emailId}`);
			}
		});

		const storage = new StorageService();
		for (const storagePath of new Set(files.map((f) => f.storagePath))) {
			const [shared] = await db
				.select({ id: attachments.id })
				.from(attachments)
				.where(eq(attachments.storagePath, storagePath))
				.limit(1);
			if (!shared) {
				await storage
					.delete(storagePath)
					.catch((error) =>
						logger.error({ error, id }, 'Failed to delete attachment file')
					);
			}
		}
		await this.removeFromIndex(
			emailIds,
			files.map((f) => f.filename)
		);
		await new AuditService().createAuditLog({
			actorIdentifier: actor.id,
			actionType: 'DELETE',
			targetType: 'ArchivedEmail',
			targetId: emailIds[0] ?? id,
			actorIp,
			details: {
				reason: 'AttachmentRemoved',
				note: reason,
				filename: file.filename,
				emails: emailIds.length,
				allSources,
			},
		});
		return emailIds.length;
	}
}

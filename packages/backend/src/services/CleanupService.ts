import { and, count, desc, eq, notInArray, or, sql, SQL } from 'drizzle-orm';
import type {
	CleanupBatchResult,
	CleanupPreview,
	CleanupRule,
	CleanupRuleField,
	User,
} from '@open-archiver/types';
import { db } from '../database';
import { archivedEmails, cleanupRules } from '../database/schema';
import { ArchivedEmailService } from './ArchivedEmailService';
import { logger } from '../config/logger';

const FIELDS: CleanupRuleField[] = ['sender', 'domain', 'subject', 'folder'];
export const CLEANUP_BATCH_SIZE = 25;

export class InvalidCleanupRuleError extends Error {}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The SQL condition for one rule. Always case-insensitive. */
function ruleCondition({ field, value }: CleanupRule): SQL {
	const v = value.toLowerCase();
	const like = escapeLike(v);
	const sender = sql`lower(coalesce(${archivedEmails.senderEmail}, ''))`;
	switch (field) {
		case 'sender':
			return sql`${sender} = ${v}`;
		case 'domain': {
			const domain = sql`split_part(${sender}, '@', 2)`;
			return sql`(${domain} = ${v} or ${domain} like ${'%.' + like})`;
		}
		case 'subject':
			return sql`lower(coalesce(${archivedEmails.subject}, '')) like ${'%' + like + '%'}`;
		case 'folder': {
			// Padded with slashes so a whole folder name matches at any depth, subfolders included.
			const path = sql`'/' || lower(coalesce(${archivedEmails.path}, '')) || '/'`;
			return sql`${path} like ${'%/' + like + '/%'}`;
		}
	}
}

export class CleanupService {
	public static async listRules(): Promise<CleanupRule[]> {
		return db
			.select({ id: cleanupRules.id, field: cleanupRules.field, value: cleanupRules.value })
			.from(cleanupRules)
			.orderBy(cleanupRules.createdAt);
	}

	public static async addRule(field: unknown, value: unknown): Promise<void> {
		if (!FIELDS.includes(field as CleanupRuleField) || typeof value !== 'string') {
			throw new InvalidCleanupRuleError('A rule needs a type and a value.');
		}
		let clean = value.trim().toLowerCase();
		if (field === 'domain') clean = clean.replace(/^\*?@|^\*\./, '');
		if (field === 'folder') clean = clean.replace(/^\/+|\/+$/g, '');
		// Very short values match far more than intended, and deletion cannot be undone.
		if (clean.length < 3 || clean.length > 200) {
			throw new InvalidCleanupRuleError('The value must be 3 to 200 characters long.');
		}
		await db
			.insert(cleanupRules)
			.values({ field: field as CleanupRuleField, value: clean })
			.onConflictDoNothing();
	}

	public static async removeRule(id: string): Promise<void> {
		await db.delete(cleanupRules).where(eq(cleanupRules.id, id));
	}

	public static async preview(sourceId?: string): Promise<CleanupPreview> {
		const rules = await this.listRules();
		const scope = sourceId ? eq(archivedEmails.ingestionSourceId, sourceId) : undefined;
		const anyRule = rules.length ? or(...rules.map(ruleCondition))! : sql`false`;
		const notHeld = eq(archivedEmails.isOnLegalHold, false);
		const countWhere = async (...conditions: (SQL | undefined)[]) => {
			const [row] = await db
				.select({ n: count() })
				.from(archivedEmails)
				.where(and(scope, ...conditions));
			return row.n;
		};

		const [matched] = await db
			.select({
				n: count(),
				bytes: sql<string>`coalesce(sum(${archivedEmails.sizeBytes}), 0)`,
			})
			.from(archivedEmails)
			.where(and(scope, anyRule, notHeld));

		const sample = await db
			.select({
				id: archivedEmails.id,
				sender: archivedEmails.senderEmail,
				subject: archivedEmails.subject,
				sentAt: archivedEmails.sentAt,
			})
			.from(archivedEmails)
			.where(and(scope, anyRule, notHeld))
			.orderBy(sql`random()`)
			.limit(50);

		const topSenders = await db
			.select({ sender: sql<string>`lower(${archivedEmails.senderEmail})`, count: count() })
			.from(archivedEmails)
			.where(and(scope, sql`not (${anyRule})`))
			.groupBy(sql`lower(${archivedEmails.senderEmail})`)
			.orderBy(desc(count()))
			.limit(15);

		return {
			total: await countWhere(),
			matched: matched.n,
			matchedBytes: Number(matched.bytes),
			onLegalHold: await countWhere(anyRule, eq(archivedEmails.isOnLegalHold, true)),
			perRule: await Promise.all(
				rules.map(async (rule) => ({
					...rule,
					matched: await countWhere(ruleCondition(rule), notHeld),
				}))
			),
			sample: sample.map((email) => ({
				id: email.id,
				sender: email.sender,
				subject: email.subject ?? '',
				sentAt: email.sentAt.toISOString(),
			})),
			topSenders: topSenders.filter((s) => s.sender),
		};
	}

	/**
	 * Deletes one batch of matching emails through the normal delete path, which removes the
	 * stored files, the search index entry and the row, and writes the audit log.
	 */
	public static async runBatch(
		actor: User,
		actorIp: string,
		sourceId: string | undefined,
		skip: string[]
	): Promise<CleanupBatchResult> {
		const rules = await this.listRules();
		if (!rules.length) return { deleted: 0, failed: [], remaining: 0 };

		const where = and(
			sourceId ? eq(archivedEmails.ingestionSourceId, sourceId) : undefined,
			or(...rules.map(ruleCondition)),
			eq(archivedEmails.isOnLegalHold, false),
			skip.length ? notInArray(archivedEmails.id, skip) : undefined
		);
		const batch = await db
			.select({ id: archivedEmails.id })
			.from(archivedEmails)
			.where(where)
			.limit(CLEANUP_BATCH_SIZE);

		let deleted = 0;
		const failed: string[] = [];
		for (const { id } of batch) {
			try {
				await ArchivedEmailService.deleteArchivedEmail(id, actor, actorIp);
				deleted++;
			} catch (error) {
				logger.error({ error, emailId: id }, 'Cleanup could not delete an email');
				failed.push(id);
			}
		}

		const [left] = await db.select({ n: count() }).from(archivedEmails).where(where);
		// Failed rows still match, but the caller will skip them from now on.
		return { deleted, failed, remaining: left.n - failed.length };
	}
}

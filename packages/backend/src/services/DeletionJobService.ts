import { and, desc, eq, gt, inArray, or } from 'drizzle-orm';
import type { DeletionJob, User } from '@open-archiver/types';
import { db } from '../database';
import { archivedEmails, deletionJobs } from '../database/schema';
import { deletionQueue } from '../jobs/queues';
import { ArchivedEmailService } from './ArchivedEmailService';
import { FilterBuilder } from './FilterBuilder';
import { SearchService } from './SearchService';
import { RetentionHook } from '../hooks/RetentionHook';
import { UserService } from './UserService';
import { logger } from '../config/logger';

const ACTIVE: DeletionJob['status'][] = ['queued', 'running'];
const RECENT_MS = 24 * 60 * 60 * 1000;
/** Keeps one query's parameter list within what PostgreSQL accepts. */
const CHUNK = 5000;
/** Removed from the search index together; one index task per email is far slower. */
const BATCH = 50;
/** This many failures in a row means nothing is going to work. */
const GIVE_UP_AFTER = 5;

const summary = {
	id: deletionJobs.id,
	label: deletionJobs.label,
	status: deletionJobs.status,
	total: deletionJobs.total,
	deleted: deletionJobs.deleted,
	failed: deletionJobs.failed,
	error: deletionJobs.error,
	createdAt: deletionJobs.createdAt,
};

const toJob = <T extends { createdAt: Date }>(row: T) => ({
	...row,
	createdAt: row.createdAt.toISOString(),
});

export class DeletionJobService {
	/** The emails among `ids` that this user may delete and that no legal hold protects. */
	public static async deletable(userId: string, ids: string[]): Promise<string[]> {
		const { drizzleFilter } = await FilterBuilder.create(userId, 'archive', 'delete');
		const allowed: string[] = [];
		const wanted = [...new Set(ids)];
		for (let start = 0; start < wanted.length; start += CHUNK) {
			const rows = await db
				.select({ id: archivedEmails.id })
				.from(archivedEmails)
				.where(
					and(
						inArray(archivedEmails.id, wanted.slice(start, start + CHUNK)),
						eq(archivedEmails.isOnLegalHold, false),
						drizzleFilter
					)
				);
			for (const row of rows) allowed.push(row.id);
		}
		return allowed;
	}

	/** The caller has already decided that this user may delete every one of `emailIds`. */
	public static async create(
		userId: string,
		actorIp: string,
		label: string,
		emailIds: string[]
	): Promise<DeletionJob> {
		const [row] = await db
			.insert(deletionJobs)
			.values({ userId, actorIp, label, emailIds, total: emailIds.length })
			.returning(summary);
		await this.enqueue(row.id);
		return toJob(row);
	}

	private static enqueue(id: string) {
		return deletionQueue.add('delete-emails', { id }, { jobId: id });
	}

	/** Jobs still running, and those of the last day that have not been dismissed. */
	public static async list(userId: string): Promise<DeletionJob[]> {
		const rows = await db
			.select(summary)
			.from(deletionJobs)
			.where(
				and(
					eq(deletionJobs.userId, userId),
					eq(deletionJobs.dismissed, false),
					or(
						inArray(deletionJobs.status, ACTIVE),
						gt(deletionJobs.createdAt, new Date(Date.now() - RECENT_MS))
					)
				)
			)
			.orderBy(desc(deletionJobs.createdAt))
			.limit(20);
		return rows.map(toJob);
	}

	/** Asks a running job to stop; hides a finished one. */
	public static async stopOrDismiss(userId: string, id: string): Promise<void> {
		const mine = and(eq(deletionJobs.id, id), eq(deletionJobs.userId, userId));
		const [job] = await db.select(summary).from(deletionJobs).where(mine);
		if (!job) return;
		await db
			.update(deletionJobs)
			.set(ACTIVE.includes(job.status) ? { cancelRequested: true } : { dismissed: true })
			.where(mine);
	}

	/** Puts back in the queue whatever a restart left unfinished. */
	public static async resume(): Promise<void> {
		const rows = await db
			.select({ id: deletionJobs.id })
			.from(deletionJobs)
			.where(inArray(deletionJobs.status, ACTIVE));
		for (const { id } of rows) await this.enqueue(id);
	}

	/**
	 * Takes these out of the search index in one task, leaving alone any that may not be
	 * deleted. Returns the ones removed.
	 */
	private static async unindex(ids: string[]): Promise<Set<string>> {
		const rows = await db
			.select({ id: archivedEmails.id })
			.from(archivedEmails)
			.where(and(inArray(archivedEmails.id, ids), eq(archivedEmails.isOnLegalHold, false)));
		const removable: string[] = [];
		for (const { id } of rows) {
			if (await RetentionHook.canDelete(id)) removable.push(id);
		}
		if (removable.length) {
			const search = new SearchService();
			const task = await search.deleteDocuments('emails', removable);
			await search.waitForTask(task.taskUid);
		}
		return new Set(removable);
	}

	/** Has these indexed again: they are still archived, but no longer searchable. */
	private static async reindex(ids: string[]) {
		if (!ids.length) return;
		await db
			.update(archivedEmails)
			.set({ isIndexed: false })
			.where(inArray(archivedEmails.id, ids));
	}

	/**
	 * Deletes through the normal delete path, recording each email. Safe to run again after an
	 * interruption: it carries on where the counters stopped. Stopping takes effect between
	 * batches.
	 */
	public static async run(id: string): Promise<void> {
		const [job] = await db.select().from(deletionJobs).where(eq(deletionJobs.id, id));
		if (!job || !ACTIVE.includes(job.status)) return;

		const update = (values: Partial<typeof deletionJobs.$inferInsert>) =>
			db.update(deletionJobs).set(values).where(eq(deletionJobs.id, id));
		const finish = (status: DeletionJob['status'], error?: string) =>
			update({ status, finishedAt: new Date(), ...(error ? { error } : {}) });

		const actor: User | null = await new UserService().findById(job.userId);
		if (!actor) {
			await finish('failed', 'The user who started this deletion no longer exists.');
			return;
		}
		await update({ status: 'running' });

		let { deleted, failed } = job;
		let failedInARow = 0;
		for (let start = deleted + failed; start < job.emailIds.length; start += BATCH) {
			const [state] = await db
				.select({ cancel: deletionJobs.cancelRequested })
				.from(deletionJobs)
				.where(eq(deletionJobs.id, id));
			if (state?.cancel) {
				await finish('cancelled');
				return;
			}

			const batch = job.emailIds.slice(start, start + BATCH);
			let unindexed: Set<string>;
			try {
				unindexed = await this.unindex(batch);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				logger.error({ error: message, jobId: id }, 'Could not update the search index');
				await finish('failed', message);
				return;
			}

			for (const [position, emailId] of batch.entries()) {
				try {
					await ArchivedEmailService.deleteArchivedEmail(emailId, actor, job.actorIp, {
						alreadyUnindexed: unindexed.has(emailId),
					});
					deleted++;
					failedInARow = 0;
					await update({ deleted });
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					if (message === 'Archived email not found') {
						// Already gone, so there is nothing left to do for it.
						deleted++;
						await update({ deleted });
						continue;
					}
					logger.error({ error: message, emailId, jobId: id }, 'Could not delete an email');
					failed++;
					await update({ failed, error: message });
					if (unindexed.has(emailId)) await this.reindex([emailId]);
					if (++failedInARow === GIVE_UP_AFTER) {
						await this.reindex(batch.slice(position + 1).filter((o) => unindexed.has(o)));
						await finish('failed');
						return;
					}
				}
			}
		}
		await finish('done');
	}
}

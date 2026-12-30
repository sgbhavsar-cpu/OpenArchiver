import { createHash } from 'node:crypto';
import { and, count, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { EmailDocument, SemanticStatus } from '@open-archiver/types';
import { config } from '../config';
import { logger } from '../config/logger';
import { db } from '../database';
import { archivedEmails, semanticEmails, semanticVectors } from '../database/schema';
import { emailPassages, passageInput, queryInput } from '../helpers/passages';
import { inClause } from '../helpers/meiliFilter';
import { embed, EmbeddingError } from './EmbeddingService';
import type { SearchService } from './SearchService';

/** The name of the embedder in the search index. */
export const EMBEDDER = 'default';

const EMAILS_PER_ROUND = 20;

/**
 * Search by meaning: gives each email's passages vectors in the search index. Keyword indexing
 * stays as it was; this follows behind it, and picks up again where it left off.
 */
export class SemanticService {
	public static get enabled(): boolean {
		return !!config.semantic.url;
	}

	/** The vector for a search query. */
	public static async embedQuery(query: string): Promise<number[]> {
		const [vector] = await embed([queryInput(config.semantic.model, query)], 15_000);
		return vector;
	}

	/** Marks emails whose search document was rebuilt, so their vectors are put back. */
	public static async invalidate(emailIds: string[]): Promise<void> {
		if (!emailIds.length) return;
		await db
			.update(semanticEmails)
			.set({ state: 'pending' })
			.where(inArray(semanticEmails.emailId, emailIds));
	}

	/**
	 * Drops the stored vectors of emails whose content was removed. Passages that other emails
	 * share are dropped too and simply made again.
	 */
	public static async forget(emailIds: string[]): Promise<void> {
		if (!emailIds.length) return;
		const rows = await db
			.select({ fingerprints: semanticEmails.fingerprints })
			.from(semanticEmails)
			.where(inArray(semanticEmails.emailId, emailIds));
		const fingerprints = [...new Set(rows.flatMap((row) => row.fingerprints))];
		for (let i = 0; i < fingerprints.length; i += 1000) {
			await db
				.delete(semanticVectors)
				.where(inArray(semanticVectors.fingerprint, fingerprints.slice(i, i + 1000)));
		}
		await this.invalidate(emailIds);
	}

	private static scope() {
		const { sources } = config.semantic;
		return and(
			eq(archivedEmails.isIndexed, true),
			sources.length ? inArray(archivedEmails.ingestionSourceId, sources) : undefined
		);
	}

	/** How far the processing has come. */
	public static async status(): Promise<SemanticStatus> {
		if (!this.enabled) return { enabled: false, done: 0, total: 0 };
		const [row] = await db
			.select({
				total: count(),
				done: sql<number>`count(*) filter (where ${semanticEmails.state} = 'done' and ${semanticEmails.model} = ${config.semantic.model})`.mapWith(
					Number
				),
			})
			.from(archivedEmails)
			.leftJoin(semanticEmails, eq(semanticEmails.emailId, archivedEmails.id))
			.where(this.scope());
		return { enabled: true, done: row.done, total: row.total };
	}

	/**
	 * Sets up the vector side of the index, once. Meilisearch refuses to add an embedder while
	 * any document has neither vectors nor a note that it has none, so that note goes on first.
	 * Changing the model starts over.
	 */
	public static async prepareIndex(search: SearchService): Promise<void> {
		const { model } = config.semantic;
		const index = await search.getIndex<EmailDocument>('emails');
		const current = (await index.getEmbedders())?.[EMBEDDER];
		const [stale] = await db
			.select({ emailId: semanticEmails.emailId })
			.from(semanticEmails)
			.where(ne(semanticEmails.model, model))
			.limit(1);
		if (current && !stale) return;

		const [probe] = await embed(['dimensions'], 120_000);
		logger.info({ model, dimensions: probe.length }, 'Setting up search by meaning');

		for (let offset = 0; ; offset += 1000) {
			const { ids } = await search.getDocumentIds('emails', { limit: 1000, offset });
			if (!ids.length) break;
			await this.writeVectors(
				search,
				ids.map((id) => ({ id, vectors: null }))
			);
		}
		const task = await index.updateEmbedders({
			[EMBEDDER]: { source: 'userProvided', dimensions: probe.length },
		});
		const result = await search.waitForTask(task.taskUid);
		if (result.status !== 'succeeded') {
			throw new Error(`Could not set up the embedder: ${result.error?.message}`);
		}
		await db.delete(semanticEmails);
	}

	private static async writeVectors(
		search: SearchService,
		documents: { id: string; vectors: number[][] | null }[]
	): Promise<void> {
		const task = await search.updateDocuments(
			'emails',
			documents.map(({ id, vectors }) => ({
				id,
				_vectors: {
					[EMBEDDER]: vectors?.length ? { embeddings: vectors, regenerate: false } : null,
				},
			}))
		);
		const result = await search.waitForTask(task.taskUid);
		if (result.status !== 'succeeded') {
			throw new Error(`Could not store vectors: ${result.error?.message}`);
		}
	}

	/** Processes waiting emails, newest first, until none are left or the time is up. */
	public static async processBacklog(search: SearchService, deadline: number): Promise<number> {
		const { model } = config.semantic;
		let processed = 0;

		while (Date.now() < deadline) {
			const waiting = await db
				.select({ id: archivedEmails.id })
				.from(archivedEmails)
				.leftJoin(semanticEmails, eq(semanticEmails.emailId, archivedEmails.id))
				.where(
					and(
						this.scope(),
						or(
							isNull(semanticEmails.emailId),
							// 'working' here is left over from a stopped run: one job runs at a time.
							inArray(semanticEmails.state, ['pending', 'working']),
							ne(semanticEmails.model, model)
						)
					)
				)
				.orderBy(desc(archivedEmails.sentAt))
				.limit(EMAILS_PER_ROUND);
			if (!waiting.length) {
				if (processed) await this.dropUnusedVectors();
				break;
			}
			processed += await this.processEmails(
				search,
				waiting.map((row) => row.id)
			);
		}
		return processed;
	}

	private static async processEmails(search: SearchService, ids: string[]): Promise<number> {
		const { model } = config.semantic;
		// Claimed before the text is read: a change from here on sets the row back to 'pending',
		// and the 'done' below then leaves it that way.
		await db
			.insert(semanticEmails)
			.values(ids.map((emailId) => ({ emailId, model, state: 'working' })))
			.onConflictDoUpdate({
				target: semanticEmails.emailId,
				set: { model, state: 'working' },
			});

		const index = await search.getIndex<EmailDocument>('emails');
		const { results } = await index.getDocuments<EmailDocument>({
			fields: ['id', 'subject', 'body', 'attachments'],
			filter: inClause('id', ids),
			limit: ids.length,
		});

		const finished: { id: string; fingerprints: string[]; vectors: number[][] | null }[] = [];
		const failed: string[] = [];
		for (const document of results) {
			try {
				finished.push({ id: document.id, ...(await this.vectorsFor(document)) });
			} catch (error) {
				// The service being down stops the run; one refused email does not.
				if (!(error instanceof EmbeddingError && error.rejected)) throw error;
				logger.warn({ emailId: document.id, error: error.message }, 'Model refused email');
				failed.push(document.id);
			}
		}

		// An email deleted meanwhile must not come back as an empty document.
		const existing = new Set(
			(
				await db
					.select({ id: archivedEmails.id })
					.from(archivedEmails)
					.where(inArray(archivedEmails.id, ids))
			).map((row) => row.id)
		);
		const write = finished.filter((email) => existing.has(email.id));
		if (write.length) await this.writeVectors(search, write);

		for (const email of write) {
			await db
				.update(semanticEmails)
				.set({ state: 'done', fingerprints: email.fingerprints, updatedAt: new Date() })
				.where(
					and(eq(semanticEmails.emailId, email.id), eq(semanticEmails.state, 'working'))
				);
		}
		// Nothing in the index to work from, or refused by the model.
		const found = new Set(results.map((document) => document.id));
		const unusable = [...failed, ...ids.filter((id) => !found.has(id))];
		if (unusable.length) {
			await db
				.update(semanticEmails)
				.set({ state: 'failed', updatedAt: new Date() })
				.where(
					and(
						inArray(semanticEmails.emailId, unusable),
						eq(semanticEmails.state, 'working')
					)
				);
		}
		return ids.length;
	}

	private static async vectorsFor(
		document: EmailDocument
	): Promise<{ fingerprints: string[]; vectors: number[][] | null }> {
		const { model, batchSize } = config.semantic;
		const inputs = emailPassages(document).map((passage) => passageInput(model, passage));
		if (!inputs.length) return { fingerprints: [], vectors: null };

		const fingerprints = inputs.map((input) =>
			createHash('sha256').update(input).digest('hex')
		);
		const stored = await db
			.select({ fingerprint: semanticVectors.fingerprint, vector: semanticVectors.vector })
			.from(semanticVectors)
			.where(
				and(
					eq(semanticVectors.model, model),
					inArray(semanticVectors.fingerprint, fingerprints)
				)
			);
		const vectors = new Map(stored.map((row) => [row.fingerprint, row.vector]));

		const missing = [...new Set(fingerprints.filter((f) => !vectors.has(f)))];
		for (let i = 0; i < missing.length; i += batchSize) {
			const batch = missing.slice(i, i + batchSize);
			const made = await embed(
				batch.map((f) => inputs[fingerprints.indexOf(f)]),
				5 * 60_000
			);
			await db
				.insert(semanticVectors)
				.values(batch.map((fingerprint, j) => ({ model, fingerprint, vector: made[j] })))
				.onConflictDoNothing();
			batch.forEach((fingerprint, j) => vectors.set(fingerprint, made[j]));
		}
		return { fingerprints, vectors: fingerprints.map((f) => vectors.get(f)!) };
	}

	/** Vectors of deleted emails are not kept. */
	private static async dropUnusedVectors(): Promise<void> {
		await db.execute(sql`
			delete from ${semanticVectors}
			where ${semanticVectors.fingerprint} not in (
				select unnest(${semanticEmails.fingerprints}) from ${semanticEmails}
			)`);
	}
}

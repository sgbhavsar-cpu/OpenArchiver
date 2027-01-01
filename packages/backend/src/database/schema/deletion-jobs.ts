import { pgTable, uuid, text, integer, boolean, jsonb, timestamp, index } from 'drizzle-orm/pg-core';

/** Bulk deletions, run in the background so that nobody has to keep a page open. */
export const deletionJobs = pgTable(
	'deletion_jobs',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id').notNull(),
		actorIp: text('actor_ip').notNull(),
		label: text('label').notNull(),
		status: text('status')
			.$type<'queued' | 'running' | 'done' | 'cancelled' | 'failed'>()
			.notNull()
			.default('queued'),
		emailIds: jsonb('email_ids').$type<string[]>().notNull(),
		total: integer('total').notNull(),
		deleted: integer('deleted').notNull().default(0),
		failed: integer('failed').notNull().default(0),
		error: text('error'),
		cancelRequested: boolean('cancel_requested').notNull().default(false),
		dismissed: boolean('dismissed').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		finishedAt: timestamp('finished_at', { withTimezone: true }),
	},
	(t) => [index('deletion_jobs_user_idx').on(t.userId, t.createdAt)]
);

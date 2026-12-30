import { index, pgTable, primaryKey, real, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { archivedEmails } from './archived-emails';

/** One vector per passage of text, so the same text is only sent to the model once. */
export const semanticVectors = pgTable(
	'semantic_vectors',
	{
		model: text('model').notNull(),
		fingerprint: text('fingerprint').notNull(),
		vector: real('vector').array().notNull(),
	},
	(table) => [primaryKey({ columns: [table.model, table.fingerprint] })]
);

/**
 * Where each email stands for search by meaning. An email with no row has not been processed.
 * 'pending' (changed since), 'working' (being processed), 'done' or 'failed'.
 */
export const semanticEmails = pgTable(
	'semantic_emails',
	{
		emailId: uuid('email_id')
			.primaryKey()
			.references(() => archivedEmails.id, { onDelete: 'cascade' }),
		model: text('model').notNull(),
		state: text('state').notNull(),
		fingerprints: text('fingerprints').array().notNull().default([]),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
	},
	(table) => [index('semantic_emails_state_idx').on(table.state)]
);

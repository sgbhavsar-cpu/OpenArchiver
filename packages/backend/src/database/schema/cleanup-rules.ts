import { pgTable, uuid, text, timestamp, unique } from 'drizzle-orm/pg-core';

/** Saved "unwanted mail" rules, applied on demand from the Cleanup page. */
export const cleanupRules = pgTable(
	'cleanup_rules',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		field: text('field').$type<'sender' | 'domain' | 'subject' | 'folder'>().notNull(),
		value: text('value').notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [unique('cleanup_rules_field_value_unique').on(t.field, t.value)]
);

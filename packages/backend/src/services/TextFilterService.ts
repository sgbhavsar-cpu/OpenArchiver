import { sql, type SQL } from 'drizzle-orm';
import type { SearchFilters, TextFilterField } from '@open-archiver/types';
import { db } from '../database';
import { archivedEmails } from '../database/schema';

/**
 * Turns text typed into a filter ("chetan") into what the search index can filter on: the
 * addresses, or for the subject the emails, that the text matches. No typo tolerance.
 *
 * The lookup spans the whole archive, but its result only narrows a search that still carries
 * the caller's permission filter, and is never returned to the caller.
 */

/** Matches `column` against `term`: anywhere in it, or only as whole words. */
function matches(column: SQL, term: string, word: boolean): SQL {
	if (word) {
		const pattern = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		return sql`${column} ~* ${`(^|[^[:alnum:]])${pattern}($|[^[:alnum:]])`}`;
	}
	return sql`${column} ilike ${`%${term.replace(/[\\%_]/g, '\\$&')}%`}`;
}

const RECIPIENT_KEYS = { to: ['to', 'cc', 'bcc'], notTo: ['to', 'cc', 'bcc'], cc: ['cc'], bcc: ['bcc'] };

async function addressesFor(
	field: Exclude<TextFilterField, 'subject'>,
	term: string,
	word: boolean
): Promise<string[]> {
	let rows: Iterable<Record<string, unknown>>;
	if (field === 'from' || field === 'notFrom') {
		const email = sql`${archivedEmails.senderEmail}`;
		const name = sql`coalesce(${archivedEmails.senderName}, '')`;
		rows = await db.execute(sql`select distinct lower(${email}) as address from ${archivedEmails}
			where ${matches(email, term, word)} or ${matches(name, term, word)}`);
	} else {
		const entries = sql.join(
			RECIPIENT_KEYS[field].map(
				(key) => sql`coalesce(${archivedEmails.recipients}->${sql.raw(`'${key}'`)}, '[]'::jsonb)`
			),
			sql` || `
		);
		const email = sql`coalesce(r.entry->>'address', '')`;
		const name = sql`coalesce(r.entry->>'name', '')`;
		rows = await db.execute(sql`select distinct lower(${email}) as address
			from ${archivedEmails}, jsonb_array_elements(${entries}) as r(entry)
			where ${matches(email, term, word)} or ${matches(name, term, word)}`);
	}
	return Array.from(rows, (row) => String(row.address)).filter(Boolean);
}

async function idsForSubject(subject: string, word: boolean): Promise<string[]> {
	// Exact keeps the text as one phrase; otherwise every word must appear, in any order.
	const terms = word ? [subject] : subject.split(/\s+/).filter(Boolean);
	const column = sql`coalesce(${archivedEmails.subject}, '')`;
	const conditions = sql.join(
		terms.map((term) => matches(column, term, word)),
		sql` and `
	);
	const rows = await db.execute(
		sql`select ${archivedEmails.id} as id from ${archivedEmails} where ${conditions}`
	);
	return Array.from(rows, (row) => String((row as Record<string, unknown>).id));
}

/** Replaces the typed values of `partial` and `word` fields with what they match. */
export async function resolveTextFilters(filters: SearchFilters): Promise<SearchFilters> {
	const resolved: SearchFilters = { ...filters };
	const modeOf = (field: TextFilterField) =>
		filters.word?.includes(field) ? true : filters.partial?.includes(field) ? false : null;

	for (const field of ['from', 'notFrom', 'to', 'notTo', 'cc', 'bcc'] as const) {
		const values = filters[field];
		const word = modeOf(field);
		if (!values?.length || word === null) continue;
		const found = await Promise.all(
			values.map((value) =>
				// Wildcards such as *@domain already have their own meaning.
				value.includes('*') ? [value] : addressesFor(field, value, word)
			)
		);
		resolved[field] = Array.from(new Set(found.flat()));
	}
	if (filters.subject) {
		resolved.ids = await idsForSubject(filters.subject, modeOf('subject') === true);
	}
	return resolved;
}

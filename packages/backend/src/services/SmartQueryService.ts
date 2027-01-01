import { sql } from 'drizzle-orm';
import { db } from '../database';
import { archivedEmails, attachments, emailAttachments } from '../database/schema';
import { understandQuery, type Person, type SearchPartKind } from '../helpers/queryUnderstanding';

const PEOPLE_TTL_MS = 5 * 60 * 1000;

/**
 * Gives the sentence reader what it needs from the database. The list of people spans the whole
 * archive, but it only narrows a search that still carries the caller's permission filter, and
 * what is shown back to the caller is only what they typed.
 */
export class SmartQueryService {
	private static people?: { at: number; list: Promise<Person[]> };

	private static loadPeople(): Promise<Person[]> {
		if (this.people && Date.now() - this.people.at < PEOPLE_TTL_MS) return this.people.list;
		const list = db
			.execute(
				sql`select lower(${archivedEmails.senderEmail}) as address,
					coalesce(${archivedEmails.senderName}, '') as name from ${archivedEmails}
				union
				select lower(coalesce(r.entry->>'address', '')), coalesce(r.entry->>'name', '')
				from ${archivedEmails}, jsonb_array_elements(
					coalesce(${archivedEmails.recipients}->'to', '[]'::jsonb) ||
					coalesce(${archivedEmails.recipients}->'cc', '[]'::jsonb) ||
					coalesce(${archivedEmails.recipients}->'bcc', '[]'::jsonb)) as r(entry)`
			)
			.then((rows) =>
				Array.from(rows as Iterable<Record<string, unknown>>, (row) => ({
					address: String(row.address),
					name: String(row.name),
				})).filter((person) => person.address)
			);
		this.people = { at: Date.now(), list };
		// A failed load must not be remembered.
		list.catch(() => (this.people = undefined));
		return list;
	}

	public static async understand(query: string, ignore?: SearchPartKind[]) {
		return understandQuery(query, await this.loadPeople(), { ignore });
	}

	/** The emails carrying an attachment whose name ends in one of these. */
	public static async emailsWithFileTypes(extensions: string[]): Promise<string[]> {
		const pattern = `\\.(${extensions.join('|')})$`;
		const rows = await db.execute(
			sql`select distinct ${emailAttachments.emailId} as id from ${emailAttachments}
				join ${attachments} on ${attachments.id} = ${emailAttachments.attachmentId}
				where ${attachments.filename} ~* ${pattern}`
		);
		return Array.from(rows as Iterable<Record<string, unknown>>, (row) => String(row.id));
	}
}

import type { ArchivedEmail, EmailArrangement } from '@open-archiver/types';

export interface MailGroup {
	key: string;
	label: string;
	emails: ArchivedEmail[];
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, days: number) =>
	new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** Outlook's date headings. Weeks start on Monday. */
export function dateGroup(
	value: Date,
	now: Date,
	labels: Record<'today' | 'yesterday' | 'lastWeek' | 'earlierThisMonth' | 'lastMonth', string>
): string {
	const day = startOfDay(value);
	const today = startOfDay(now);
	const monday = addDays(today, -((today.getDay() + 6) % 7));

	if (day >= today) return labels.today;
	if (day >= addDays(today, -1)) return labels.yesterday;
	if (day >= monday) return day.toLocaleDateString(undefined, { weekday: 'long' });
	if (day >= addDays(monday, -7)) return labels.lastWeek;
	const month = new Date(today.getFullYear(), today.getMonth(), 1);
	if (day >= month) return labels.earlierThisMonth;
	if (day >= new Date(today.getFullYear(), today.getMonth() - 1, 1)) return labels.lastMonth;
	return day.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

/** The same key the server groups by, so group counts can be looked up. */
export function groupKey(email: ArchivedEmail, arrange: EmailArrangement): string {
	const sender = (email.senderEmail ?? '').toLowerCase();
	const recipient = (email.recipients[0]?.email ?? '').toLowerCase();
	if (arrange === 'recipient') return recipient;
	if (arrange === 'recipient_domain') return recipient.split('@')[1] ?? '';
	if (arrange === 'sender') return sender;
	if (arrange === 'domain') return sender.split('@')[1] ?? '';
	return (email.subject ?? '')
		.toLowerCase()
		.replace(/^\s*((re|fw|fwd)\s*:\s*)+/, '')
		.trim();
}

/** Splits an already sorted page into runs under one heading each. */
export function groupEmails(
	emails: ArchivedEmail[],
	arrange: EmailArrangement,
	labels: Parameters<typeof dateGroup>[2] & { noSender: string; noRecipient: string; noSubject: string },
	now = new Date()
): MailGroup[] {
	const groups: MailGroup[] = [];
	for (const email of emails) {
		const byDate = arrange === 'date_desc' || arrange === 'date_asc';
		const key = byDate
			? dateGroup(new Date(email.sentAt), now, labels)
			: groupKey(email, arrange);
		let group = groups.at(-1);
		if (!group || group.key !== key) {
			let label = key;
			if (arrange === 'sender') label = email.senderName || email.senderEmail || labels.noSender;
			if (arrange === 'domain') label = key || labels.noSender;
			if (arrange === 'recipient') {
				const first = email.recipients[0];
				label = first?.name || first?.email || labels.noRecipient;
			}
			if (arrange === 'recipient_domain') label = key || labels.noRecipient;
			if (arrange === 'subject') {
				label = (email.subject ?? '').replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '') || labels.noSubject;
			}
			group = { key, label, emails: [] };
			groups.push(group);
		}
		group.emails.push(email);
	}
	return groups;
}

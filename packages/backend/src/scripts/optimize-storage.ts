/**
 * Compresses stored emails and attachments and shares the space of identical files.
 *
 *   node packages/backend/dist/scripts/optimize-storage.js           report only
 *   node packages/backend/dist/scripts/optimize-storage.js --apply   rewrite the files
 *
 * Run it while nothing is importing or being deleted. It is safe to run again.
 */
import { sql } from 'drizzle-orm';
import { db } from '../database';
import { StorageService } from '../services/StorageService';

async function main() {
	const apply = process.argv.includes('--apply');

	const [running] = await db.execute<{ count: string }>(
		sql`select count(*) as count from sync_sessions`
	);
	if (apply && Number(running.count) > 0) {
		throw new Error('An import or sync is running. Try again when it has finished.');
	}

	const rows = await db.execute<{ hash: string; path: string }>(sql`
		select storage_hash_sha256 as hash, storage_path as path from archived_emails
		union
		select content_hash_sha256, storage_path from attachments
		order by 1, 2`);
	const groups = new Map<string, string[]>();
	for (const { hash, path } of rows) {
		const paths = groups.get(hash);
		if (paths) paths.push(path);
		else groups.set(hash, [path]);
	}

	const storage = new StorageService();
	let before = 0;
	let after = 0;
	let done = 0;
	const unreadable: string[] = [];
	for (const [hash, paths] of groups) {
		const result = await storage.optimizeDuplicates(paths, hash, apply);
		before += result.before;
		after += result.after;
		unreadable.push(...result.unreadable);
		if (++done % 1000 === 0) console.log(`${done} of ${groups.size}...`);
	}

	const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
	console.log(`Files: ${rows.length}, distinct contents: ${groups.size}`);
	console.log(`On disk before: ${mb(before)}`);
	console.log(`${apply ? 'On disk now' : 'Would become about'}: ${mb(after)}`);
	console.log(`Could not be read or failed the checksum (left as they are): ${unreadable.length}`);
	for (const path of unreadable.slice(0, 20)) console.log(`  ${path}`);
}

main()
	.then(() => process.exit(0))
	.catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});

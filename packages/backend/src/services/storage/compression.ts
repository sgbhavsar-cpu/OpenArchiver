import { gzip, gunzip } from 'zlib';
import { promisify } from 'util';

/**
 * Marks a stored file as gzip-compressed. Files without it are read as they are, so archives written
 * before compression stay readable. SHOULD NOT BE ALTERED.
 */
const COMPRESSION_PREFIX = Buffer.from('oa_gz_v1::');

const compress = promisify(gzip);
const decompress = promisify(gunzip);

/** Archived emails and attachments. Not uploaded import files, which are read back as streams. */
export const isCompressible = (path: string): boolean =>
	!path.includes('/tmp/') && (path.endsWith('.eml') || path.includes('/attachments/'));

export const isPacked = (content: Buffer): boolean =>
	content.subarray(0, COMPRESSION_PREFIX.length).equals(COMPRESSION_PREFIX);

/** Compresses when it saves at least 5%; already-compressed formats are kept as they are. */
export async function pack(content: Buffer): Promise<Buffer> {
	const packed = Buffer.concat([COMPRESSION_PREFIX, await compress(content)]);
	// Content that happens to start with the marker must be wrapped, or it would be misread.
	return packed.length < content.length * 0.95 || isPacked(content) ? packed : content;
}

export async function unpack(content: Buffer): Promise<Buffer> {
	return isPacked(content) ? decompress(content.subarray(COMPRESSION_PREFIX.length)) : content;
}

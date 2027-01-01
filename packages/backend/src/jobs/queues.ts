import { Queue } from 'bullmq';
import { connection } from '../config/redis';

// Default job options
const defaultJobOptions = {
	attempts: 5,
	backoff: {
		type: 'exponential',
		delay: 1000,
	},
	removeOnComplete: {
		count: 1000,
	},
	removeOnFail: {
		count: 5000,
	},
};

export const ingestionQueue = new Queue('ingestion', {
	connection,
	defaultJobOptions,
});

export const indexingQueue = new Queue('indexing', {
	connection,
	defaultJobOptions,
});

// Queue for the Data Lifecycle Manager (retention policy enforcement)
export const complianceLifecycleQueue = new Queue('compliance-lifecycle', {
	connection,
	defaultJobOptions,
});

// Search by meaning. Separate, so slow model calls never hold up keyword indexing.
export const semanticQueue = new Queue('semantic', {
	connection,
	defaultJobOptions: {
		attempts: 1,
		removeOnComplete: { count: 20 },
		removeOnFail: { count: 50 },
	},
});

// Bulk deletions asked for by users. The row in `deletion_jobs` holds the progress, so the queue
// keeps nothing once a job ends, which also lets an interrupted one be queued again by its id.
export const deletionQueue = new Queue('deletion', {
	connection,
	defaultJobOptions: {
		attempts: 3,
		backoff: { type: 'exponential', delay: 5000 },
		removeOnComplete: true,
		removeOnFail: true,
	},
});

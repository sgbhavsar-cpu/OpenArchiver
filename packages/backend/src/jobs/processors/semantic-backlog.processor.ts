import { SearchService } from '../../services/SearchService';
import { SemanticService } from '../../services/SemanticService';
import { logger } from '../../config/logger';

/** One run works for at most this long; the next scheduled run carries on. */
const RUN_MS = 10 * 60 * 1000;

export default async function semanticBacklogProcessor() {
	const search = new SearchService();
	await SemanticService.prepareIndex(search);
	const processed = await SemanticService.processBacklog(search, Date.now() + RUN_MS);
	if (processed) {
		const { done, total } = await SemanticService.status();
		logger.info({ processed, done, total }, 'Processed emails for search by meaning');
	}
}

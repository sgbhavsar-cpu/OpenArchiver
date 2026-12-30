import 'dotenv/config';
import { intFromEnv } from '../helpers/intFromEnv';

const numberFromEnv = (name: string, fallback: number): number => {
	const value = Number.parseFloat(process.env[name] ?? '');
	return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
};

/**
 * Search by meaning. Off until SEMANTIC_SEARCH_URL is set. The URL is any OpenAI-compatible
 * embeddings endpoint: a local Ollama (`http://ollama:11434/v1`) keeps all mail text on this
 * machine; a cloud URL sends the text of every email and attachment to that provider.
 */
export const semanticConfig = {
	url: (process.env.SEMANTIC_SEARCH_URL || '').replace(/\/+$/, ''),
	model: process.env.SEMANTIC_SEARCH_MODEL || 'embeddinggemma',
	apiKey: process.env.SEMANTIC_SEARCH_API_KEY || '',
	/** Results scoring below this are left out. */
	minScore: numberFromEnv('SEMANTIC_SEARCH_MIN_SCORE', 0.62),
	/** 0 is keywords only, 1 is meaning only. */
	ratio: numberFromEnv('SEMANTIC_SEARCH_RATIO', 0.5),
	/** Ingestion source ids to process; empty means all. */
	sources: (process.env.SEMANTIC_SEARCH_SOURCES || '')
		.split(',')
		.map((id) => id.trim())
		.filter(Boolean),
	/** How many passages go to the model in one request. */
	batchSize: intFromEnv('SEMANTIC_SEARCH_BATCH', 16, 1),
};

import { storage } from './storage';
import { app } from './app';
import { searchConfig, meiliConfig, indexingConfig } from './search';
import { connection as redisConfig } from './redis';
import { apiConfig } from './api';
import { ingestionConfig } from './ingestion';
import { semanticConfig } from './semantic';

export const config = {
	storage,
	app,
	search: searchConfig,
	meili: meiliConfig,
	indexing: indexingConfig,
	ingestion: ingestionConfig,
	semantic: semanticConfig,
	redis: redisConfig,
	api: apiConfig,
};

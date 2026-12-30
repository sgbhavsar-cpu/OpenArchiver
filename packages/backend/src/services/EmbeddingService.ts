import { config } from '../config';

export class EmbeddingError extends Error {
	constructor(
		message: string,
		/** The HTTP status, when the model service answered at all. */
		public status?: number
	) {
		super(message);
	}

	/** True when this text was refused, so sending it again would fail the same way. */
	get rejected(): boolean {
		return this.status === 400 || this.status === 413 || this.status === 422;
	}
}

/** Turns texts into vectors through an OpenAI-compatible embeddings endpoint. */
export async function embed(input: string[], timeoutMs: number): Promise<number[][]> {
	const { url, model, apiKey } = config.semantic;
	const response = await fetch(`${url}/embeddings`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(apiKey && { Authorization: `Bearer ${apiKey}` }),
		},
		body: JSON.stringify({ model, input }),
		signal: AbortSignal.timeout(timeoutMs),
	});
	if (!response.ok) {
		const detail = (await response.text().catch(() => '')).slice(0, 300);
		throw new EmbeddingError(
			`Embedding request failed (${response.status}): ${detail}`,
			response.status
		);
	}
	const result = (await response.json()) as { data: { index: number; embedding: number[] }[] };
	if (result.data?.length !== input.length) {
		throw new EmbeddingError('The model returned a different number of vectors than texts');
	}
	return result.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

import { createHash } from 'crypto';
import type { IDataObject, IExecuteFunctions, IHttpRequestMethods, JsonObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';

const RETRIES = 3;
export const POLL_MS = 10_000;

export interface Answer extends IDataObject {
	task_id: string;
	outcome: string;
	result: IDataObject | null;
}
export interface Task extends IDataObject {
	status: string;
	requests: Answer[];
	next_offset: number | null;
}

/** One request to the API. Rate limits and server errors are retried. */
export async function api<T>(
	this: IExecuteFunctions,
	itemIndex: number,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	headers: IDataObject = {},
): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		const send = this.helpers.httpRequestWithAuthentication.call(this, 'askPullApi', {
			method,
			url: 'https://api.askpull.app' + path,
			headers,
			body,
			json: true,
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
			// The key must never follow a redirect to another address.
			disableFollowRedirect: true,
			timeout: 60_000,
		});
		let response;
		try {
			response = await send;
		} catch (error) {
			if (attempt >= RETRIES)
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex });
			await sleep(2 ** attempt * 1000);
			continue;
		}
		const status = response.statusCode as number;
		if (status >= 200 && status < 300) return response.body as T;
		if (attempt >= RETRIES || (status !== 429 && status < 500)) {
			const code = response.body?.error;
			throw new NodeApiError(this.getNode(), (response.body ?? {}) as JsonObject, {
				itemIndex,
				httpCode: String(status),
				message: typeof code === 'string' ? `AskPull rejected the request: ${code}` : undefined,
				description: 'See https://askpull.app/en/docs/errors for what each code means',
			});
		}
		const after = Number(response.headers?.['retry-after']);
		await sleep(Math.min(after > 0 ? after : 2 ** attempt, 60) * 1000);
	}
}

/** Get a free quote and stop when it is over the limit. */
export async function quote(
	this: IExecuteFunctions,
	itemIndex: number,
	request: IDataObject,
	maxPrice: number,
): Promise<number> {
	const { max_price_usd: price } = (await api.call(
		this,
		itemIndex,
		'POST',
		'/v1/answers/quote',
		request,
	)) as { max_price_usd: number };
	if (price > maxPrice) {
		throw new NodeOperationError(
			this.getNode(),
			`This would cost up to $${price}, over the limit of $${maxPrice}`,
			{
				itemIndex,
				description: 'It was not submitted. Raise Max Price, or use fewer platforms or samples.',
			},
		);
	}
	return price;
}

export async function submit(
	this: IExecuteFunctions,
	itemIndex: number,
	request: IDataObject,
	price: number,
): Promise<{ task_id: string; answer_count: number; max_price_usd: number }> {
	// The same item in the same run always gets the same key, so "Retry On Fail" cannot pay twice.
	const run = [
		this.getExecutionId(),
		this.getNode().id,
		this.getWorkflowDataProxy(itemIndex).$runIndex,
		itemIndex,
		JSON.stringify(request),
	];
	const { task_id, answer_count } = (await api.call(
		this,
		itemIndex,
		'POST',
		'/v1/answers',
		request,
		{
			'Idempotency-Key': 'n8n-' + createHash('sha256').update(run.join('\n')).digest('hex'),
			'X-Max-Price': price.toFixed(6),
		},
	)) as { task_id: string; answer_count: number };
	return { task_id, answer_count, max_price_usd: price };
}

/** Every answer of a task, page by page. */
export async function answers(
	this: IExecuteFunctions,
	itemIndex: number,
	taskId: string,
): Promise<Answer[]> {
	const all: Answer[] = [];
	for (let offset: number | null = 0; offset !== null; ) {
		const page: Task = await task.call(this, itemIndex, taskId, offset);
		all.push(...page.requests);
		offset = page.next_offset;
	}
	return all;
}

export async function task(
	this: IExecuteFunctions,
	itemIndex: number,
	taskId: string,
	offset = 0,
): Promise<Task> {
	return (await api.call(
		this,
		itemIndex,
		'GET',
		`/v1/tasks/${encodeURIComponent(taskId)}?offset=${offset}`,
	)) as Task;
}

/** The fields most workflows need. */
export function simplify(answer: Answer): IDataObject {
	const result = answer.result ?? {};
	const sources = (result.sources as Array<{ url: string; cited: boolean | null }> | null) ?? [];
	const urls = (cited: boolean | null) =>
		sources.filter((s) => (s.cited ?? null) === cited).map((s) => s.url);
	return {
		platform: answer.engine,
		question: answer.prompt,
		sample: answer.sample,
		outcome: answer.outcome,
		error: answer.error,
		answer: result.text ?? null,
		cited: urls(true),
		found_not_cited: urls(false),
		// Some platforms list sources without saying which ones they used.
		sources_unclear: urls(null),
		search_queries: result.search_queries ?? [],
		captured_at: result.captured_at ?? null,
		answer_id: answer.answer_id,
		task_id: answer.task_id,
	};
}

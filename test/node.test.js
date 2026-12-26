// Runs the built node against a small stand-in for the API and for n8n's helpers.
const assert = require('node:assert/strict');
const { beforeEach, test } = require('node:test');
const workflow = require('n8n-workflow');

const waits = [];
Object.defineProperty(workflow, 'sleep', { value: async (ms) => void waits.push(ms) });
const { AskPull } = require('../dist/nodes/AskPull/AskPull.node.js');
const { AskPullApi } = require('../dist/credentials/AskPullApi.credentials.js');

const answer = (n, outcome = 'answered') => ({
	answer_id: 'req_' + n,
	task_id: 'task_1',
	engine: 'doubao.web',
	prompt: 'Q',
	sample: n,
	outcome,
	error: null,
	charged_micros: 19100,
	result:
		outcome === 'answered'
			? {
					text: 'Answer ' + n,
					sources: [
						{ url: 'https://a.example', cited: true },
						{ url: 'https://b.example', cited: false },
						{ url: 'https://c.example', cited: null },
					],
					search_queries: ['crm'],
					captured_at: '2026-12-26T00:00:00Z',
				}
			: null,
});

let seen, replies;
beforeEach(() => {
	seen = [];
	replies = {};
	waits.length = 0;
});
const ok = (body, statusCode = 200) => ({ statusCode, headers: {}, body });

function run(items, { continueOnFail = false, runIndex = 0 } = {}) {
	const defaults = {
		operation: 'ask',
		question: 'Q',
		platforms: ['doubao.web'],
		samples: 1,
		maxPrice: 0.1,
		wait: true,
		simplify: true,
		additionalFields: {},
		reportFields: {},
	};
	const context = {
		getInputData: () => items.map((json) => ({ json })),
		getNodeParameter: (name, i) => ({ ...defaults, ...items[i] })[name],
		getNode: () => ({
			id: 'node-1',
			name: 'AskPull',
			type: 'askPull',
			typeVersion: 1,
			parameters: {},
		}),
		getExecutionId: () => '42',
		getWorkflowDataProxy: () => ({ $runIndex: runIndex }),
		getExecutionCancelSignal: () => undefined,
		continueOnFail: () => continueOnFail,
		helpers: {
			async httpRequestWithAuthentication(credential, options) {
				assert.equal(credential, 'askPullApi');
				assert.equal(options.disableFollowRedirect, true);
				const path = options.url.replace('https://api.askpull.app', '');
				seen.push({ ...options, path });
				const route = path.split('?')[0];
				const queue = replies[route];
				const reply = Array.isArray(queue) ? (queue.length > 1 ? queue.shift() : queue[0]) : queue;
				if (reply instanceof Error) throw reply;
				return typeof reply === 'function' ? reply(options, path) : reply;
			},
		},
	};
	return new AskPull().execute.call(context).then(([rows]) => rows);
}
const paths = () => seen.map((s) => s.path);

test('asks, waits and returns one item per answer, page by page', async () => {
	const all = Array.from({ length: 12 }, (_, i) => answer(i + 1));
	let polls = 0;
	replies = {
		'/v1/answers/quote': ok({ max_price_usd: 0.0573 }),
		'/v1/answers': ok({ task_id: 'task_1', answer_count: 12 }, 202),
		'/v1/tasks/task_1': (_, path) => {
			const offset = Number(path.split('offset=')[1]);
			return ok({
				status: polls++ ? 'completed' : 'processing',
				requests: all.slice(offset, offset + 10),
				next_offset: offset + 10 < all.length ? offset + 10 : null,
			});
		},
	};
	const rows = await run([
		{
			samples: 12,
			additionalFields: {
				otherPlatforms: 'doubao.app, doubao.web',
				region: '北京',
				country: '',
				thinking: true,
			},
		},
	]);
	const [quote, submit] = seen;
	const request = {
		prompt: 'Q',
		engines: ['doubao.web', 'doubao.app'],
		samples: 12,
		region: '北京',
		thinking: true,
	};
	assert.deepEqual([quote.body, submit.body], [request, request]);
	assert.equal(submit.headers['X-Max-Price'], '0.057300');
	assert.match(submit.headers['Idempotency-Key'], /^n8n-[0-9a-f]{64}$/);
	assert.deepEqual(waits, [10_000]);
	assert.equal(rows.length, 12);
	assert.deepEqual(rows[0].pairedItem, { item: 0 });
	assert.deepEqual(rows[0].json, {
		platform: 'doubao.web',
		question: 'Q',
		sample: 1,
		outcome: 'answered',
		error: null,
		answer: 'Answer 1',
		cited: ['https://a.example'],
		found_not_cited: ['https://b.example'],
		sources_unclear: ['https://c.example'],
		search_queries: ['crm'],
		captured_at: '2026-12-26T00:00:00Z',
		answer_id: 'req_1',
		task_id: 'task_1',
	});
});

test('one item over the limit stops the run before anything is submitted', async () => {
	replies = { '/v1/answers/quote': [ok({ max_price_usd: 0.02 }), ok({ max_price_usd: 0.5 })] };
	await assert.rejects(run([{}, {}]), /would cost up to \$0\.5, over the limit of \$0\.1/);
	assert.deepEqual(paths(), ['/v1/answers/quote', '/v1/answers/quote']);
});

test('continue on fail keeps the other items and their order', async () => {
	replies = {
		'/v1/answers/quote': [ok({ max_price_usd: 0.5 }), ok({ max_price_usd: 0.02 })],
		'/v1/answers': ok({ task_id: 'task_1', answer_count: 1 }, 202),
		'/v1/tasks/task_1': ok({
			status: 'partial',
			requests: [answer(1, 'failed')],
			next_offset: null,
		}),
	};
	const rows = await run([{}, {}], { continueOnFail: true });
	assert.match(rows[0].json.error, /over the limit/);
	assert.deepEqual([rows[1].json.outcome, rows[1].json.answer], ['failed', null]);
	assert.deepEqual(
		rows.map((r) => r.pairedItem.item),
		[0, 1],
	);
});

test('a retry of the same run reuses its key, and another item or run does not', async () => {
	replies = {
		'/v1/answers/quote': ok({ max_price_usd: 0.02 }),
		'/v1/answers': ok({ task_id: 'task_1', answer_count: 1 }, 202),
	};
	const keys = async (options) => {
		seen = [];
		const rows = await run([{ wait: false }, { wait: false }], options);
		assert.deepEqual(rows[0].json, { task_id: 'task_1', answer_count: 1, max_price_usd: 0.02 });
		return seen.filter((s) => s.path === '/v1/answers').map((s) => s.headers['Idempotency-Key']);
	};
	const first = await keys();
	assert.notEqual(first[0], first[1]);
	assert.deepEqual(await keys(), first);
	assert.notEqual((await keys({ runIndex: 1 }))[0], first[0]);
});

test('waiting stops at the limit and returns pending answers', async () => {
	replies = {
		'/v1/answers/quote': ok({ max_price_usd: 0.02 }),
		'/v1/answers': ok({ task_id: 'task_1', answer_count: 2 }, 202),
		'/v1/tasks/task_1': ok({
			status: 'processing',
			requests: [answer(1), answer(2, 'pending')],
			next_offset: null,
		}),
	};
	const rows = await run([{ additionalFields: { waitLimit: 0.1 } }]);
	assert.deepEqual(
		rows.map((r) => r.json.outcome),
		['answered', 'pending'],
	);
});

test('rate limits, server errors and lost connections are retried with the same key', async () => {
	replies = {
		'/v1/answers/quote': ok({ max_price_usd: 0.02 }),
		'/v1/answers': [
			{ statusCode: 429, headers: { 'retry-after': '7' }, body: { error: 'rate_limited' } },
			Error('socket hang up'),
			ok({ error: 'internal_error' }, 500),
			ok({ task_id: 'task_1', answer_count: 1 }, 202),
		],
	};
	await run([{ wait: false }]);
	const sent = seen.filter((s) => s.path === '/v1/answers');
	assert.equal(new Set(sent.map((s) => s.headers['Idempotency-Key'])).size, 1);
	assert.deepEqual(waits, [7000, 2000, 4000]);
});

test('a rejection names the code and is not retried', async () => {
	replies = {
		'/v1/answers/quote': ok({ max_price_usd: 0.02 }),
		'/v1/answers': ok({ error: 'insufficient_balance' }, 402),
	};
	await assert.rejects(
		run([{}]),
		(e) => /insufficient_balance/.test(e.message) && e.httpCode === '402',
	);
	assert.equal(seen.length, 2);
});

test('reads an earlier task, raw when asked', async () => {
	replies = {
		'/v1/tasks/task_1': ok({ status: 'completed', requests: [answer(1)], next_offset: null }),
	};
	const [row] = await run([{ operation: 'getAll', taskId: 'task_1', simplify: false }]);
	assert.equal(row.json.charged_micros, 19100);
});

test('counts brand mentions for free', async () => {
	replies = {
		'/v1/reports/visibility': ok({ rows: [{ engine: 'doubao.web' }, { engine: 'qwen.web' }] }),
	};
	const rows = await run([
		{
			operation: 'visibility',
			taskIds: 'task_1, task_2',
			brand: 'Acme',
			reportFields: { domains: 'acme.com', aliases: '' },
		},
	]);
	assert.deepEqual(seen[0].body, {
		task_ids: ['task_1', 'task_2'],
		brand: 'Acme',
		domains: ['acme.com'],
	});
	assert.deepEqual(
		rows.map((r) => r.json.engine),
		['doubao.web', 'qwen.web'],
	);
});

test('the key goes in the header and the menu holds every default', () => {
	const credential = new AskPullApi();
	assert.equal(
		credential.authenticate.properties.headers.Authorization,
		'=Bearer {{$credentials?.apiKey}}',
	);
	assert.equal(credential.properties[0].typeOptions.password, true);
	const menu = new AskPull().description.properties.find((p) => p.name === 'platforms');
	const ids = menu.options.map((o) => o.value);
	for (const id of menu.default) assert.ok(ids.includes(id), id);
});

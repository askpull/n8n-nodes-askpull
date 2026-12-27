import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, sleep } from 'n8n-workflow';

import { answers, api, POLL_MS, quote, simplify, submit, task } from './api';
import { platforms } from './platforms';

const list = (text: string) =>
	text
		.split(',')
		.map((v) => v.trim())
		.filter(Boolean);

export class AskPull implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'AskPull',
		name: 'askPull',
		icon: { light: 'file:../../icons/askpull.svg', dark: 'file:../../icons/askpull.dark.svg' },
		group: ['input'],
		version: [1],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Ask Doubao, DeepSeek, ChatGPT, Gemini and other AI platforms a question and get the answer users see, with its sources',
		defaults: { name: 'AskPull' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'askPullApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Answer', value: 'answer' },
					{ name: 'Report', value: 'report' },
				],
				default: 'answer',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['answer'] } },
				options: [
					{
						name: 'Ask',
						value: 'ask',
						action: 'Ask AI platforms a question',
						description: 'Ask a question on one or more AI platforms',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						action: 'Get many answers of a task',
						description: 'Read the answers of an earlier task, free of charge',
					},
				],
				default: 'ask',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['report'] } },
				options: [
					{
						name: 'Get Brand Visibility',
						value: 'visibility',
						action: 'Get the brand visibility of a report',
						description:
							'Count how often collected answers name a brand and cite its websites, free of charge',
					},
				],
				default: 'visibility',
			},
			{
				displayName: 'Question',
				name: 'question',
				type: 'string',
				typeOptions: { rows: 3 },
				required: true,
				default: '',
				placeholder: 'e.g. Which CRM suits a team of five?',
				description: 'What to ask, worded as a user would type it',
				displayOptions: { show: { resource: ['answer'], operation: ['ask'] } },
			},
			{
				displayName: 'Platforms',
				name: 'platforms',
				type: 'multiOptions',
				required: true,
				options: platforms,
				default: ['doubao.web', 'deepseek.web', 'chatgpt.web'],
				description:
					'Where to ask. Each platform has <a href="https://askpull.app/en/pricing">its own price</a>.',
				displayOptions: { show: { resource: ['answer'], operation: ['ask'] } },
			},
			{
				displayName: 'Samples',
				name: 'samples',
				type: 'number',
				required: true,
				typeOptions: { minValue: 1, maxValue: 100 },
				default: 1,
				description:
					'How many times to ask on each platform. Answers change from run to run, so use at least 30 to measure a rate.',
				displayOptions: { show: { resource: ['answer'], operation: ['ask'] } },
			},
			{
				displayName: 'Max Price (USD)',
				name: 'maxPrice',
				type: 'number',
				required: true,
				typeOptions: { minValue: 0, numberPrecision: 4 },
				default: 0.1,
				description:
					'The most each input item can cost. A free quote comes first, and nothing is submitted when it is higher.',
				displayOptions: { show: { resource: ['answer'], operation: ['ask'] } },
			},
			{
				displayName: 'Wait for Answers',
				name: 'wait',
				type: 'boolean',
				required: true,
				default: true,
				description:
					'Whether to wait and return the answers. Turn off to get the task ID right away and read the answers later.',
				displayOptions: { show: { resource: ['answer'], operation: ['ask'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['answer'], operation: ['ask'] } },
				options: [
					{
						displayName: 'Country',
						name: 'country',
						type: 'string',
						default: '',
						placeholder: 'e.g. DE',
						description:
							'Two-letter country code to ask from. Every selected platform must support it.',
					},
					{
						displayName: 'Deep Thinking',
						name: 'thinking',
						type: 'boolean',
						default: false,
						description:
							'Whether to use the deep thinking mode, which costs extra. Every selected platform must support it.',
					},
					{
						displayName: 'Other Platform IDs',
						name: 'otherPlatforms',
						type: 'string',
						default: '',
						placeholder: 'e.g. doubao.app, qwen.app',
						description:
							'More endpoint IDs from the <a href="https://askpull.app/en/pricing">price list</a>, separated by commas',
					},
					{
						displayName: 'Region',
						name: 'region',
						type: 'string',
						default: '',
						placeholder: 'e.g. TX',
						description:
							'A US state code, a city or a province of China, written as in the <a href="https://askpull.app/en/docs/regions">list of regions</a>. Every selected platform must support it.',
					},
					{
						displayName: 'Screenshot',
						name: 'screenshot',
						type: 'boolean',
						default: false,
						description:
							'Whether to also capture a screenshot, which costs extra. Every selected platform must support it.',
					},
					{
						displayName: 'Wait Limit (Minutes)',
						name: 'waitLimit',
						type: 'number',
						typeOptions: { minValue: 1, maxValue: 65 },
						default: 10,
						description:
							'When to stop waiting. Unfinished answers come back as pending, keep running and can still be charged.',
					},
					{
						displayName: 'Webhook URL',
						name: 'webhookUrl',
						type: 'string',
						default: '',
						placeholder: 'e.g. {{ $execution.resumeUrl }}',
						description:
							'A public HTTPS address to call when the task has ended, such as the resume URL of a Wait node',
					},
				],
			},
			{
				displayName: 'Task ID',
				name: 'taskId',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. {{ $json.task_id }}',
				description:
					'The task_id returned when the question was asked. Answers are kept for 7 days.',
				displayOptions: { show: { resource: ['answer'], operation: ['getAll'] } },
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description:
					'Whether to return a simplified version of the response instead of the raw data',
				displayOptions: { show: { resource: ['answer'] } },
			},
			{
				displayName: 'Task IDs',
				name: 'taskIds',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. {{ $json.task_id }}',
				description: 'Tasks whose answers to count, separated by commas. Up to 20.',
				displayOptions: { show: { resource: ['report'], operation: ['visibility'] } },
			},
			{
				displayName: 'Brand',
				name: 'brand',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. Notion',
				description: 'The name to look for',
				displayOptions: { show: { resource: ['report'], operation: ['visibility'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'reportFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['report'], operation: ['visibility'] } },
				options: [
					{
						displayName: 'Aliases',
						name: 'aliases',
						type: 'string',
						default: '',
						description: 'Other spellings of the brand, separated by commas',
					},
					{
						displayName: 'Competitors',
						name: 'competitors',
						type: 'string',
						default: '',
						description: 'Competing brands to compare with, separated by commas',
					},
					{
						displayName: 'Domains',
						name: 'domains',
						type: 'string',
						default: '',
						placeholder: 'e.g. notion.com, notion.so',
						description:
							'The websites of the brand, separated by commas, to see how often answers cite them',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const count = this.getInputData().length;
		const output: INodeExecutionData[][] = Array.from({ length: count }, () => []);
		const quoted: Array<{ item: number; request: IDataObject; price: number; minutes: number }> =
			[];
		const waiting: Array<{ item: number; taskId: string; until: number }> = [];
		const add = (item: number, rows: IDataObject[]) =>
			output[item].push(...rows.map((json) => ({ json, pairedItem: { item } })));
		const attempt = async (item: number, run: () => Promise<void>) => {
			if (!this.continueOnFail()) return await run();
			try {
				await run();
			} catch (error) {
				add(item, [{ error: (error as Error).message }]);
			}
		};
		const read = async (item: number, taskId: string) => {
			const all = await answers.call(this, item, taskId);
			add(item, this.getNodeParameter('simplify', item) ? all.map(simplify) : all);
		};

		for (let item = 0; item < count; item++) {
			await attempt(item, async () => {
				const operation = this.getNodeParameter('operation', item) as string;
				if (operation === 'getAll') {
					await read(item, this.getNodeParameter('taskId', item) as string);
					return;
				}
				if (operation === 'visibility') {
					const extra = this.getNodeParameter('reportFields', item) as Record<string, string>;
					const body: IDataObject = {
						task_ids: list(this.getNodeParameter('taskIds', item) as string),
						brand: this.getNodeParameter('brand', item),
					};
					for (const [name, value] of Object.entries(extra)) if (value) body[name] = list(value);
					const report = (await api.call(this, item, 'POST', '/v1/reports/visibility', body)) as {
						rows: IDataObject[];
					};
					add(item, report.rows);
					return;
				}
				const extra = this.getNodeParameter('additionalFields', item) as IDataObject;
				const chosen = this.getNodeParameter('platforms', item) as string[];
				const request: IDataObject = {
					prompt: this.getNodeParameter('question', item),
					engines: [...new Set([...chosen, ...list((extra.otherPlatforms as string) ?? '')])],
					samples: this.getNodeParameter('samples', item),
				};
				for (const name of ['country', 'region', 'screenshot', 'thinking'])
					if (extra[name]) request[name] = extra[name];
				if (extra.webhookUrl) request.webhook_url = extra.webhookUrl;
				const maxPrice = this.getNodeParameter('maxPrice', item) as number;
				const price = await quote.call(this, item, request, maxPrice);
				quoted.push({ item, request, price, minutes: (extra.waitLimit as number) || 10 });
			});
		}

		// Submit only after every quote has passed, so a rejected item cannot leave others half paid.
		for (const { item, request, price, minutes } of quoted) {
			await attempt(item, async () => {
				const created = await submit.call(this, item, request, price);
				if (this.getNodeParameter('wait', item))
					waiting.push({ item, taskId: created.task_id, until: Date.now() + minutes * 60_000 });
				else add(item, [created]);
			});
		}

		// All tasks are running by now, so the node takes about as long as the slowest one.
		for (const { item, taskId, until } of waiting) {
			await attempt(item, async () => {
				for (;;) {
					const { status } = await task.call(this, item, taskId);
					if (['completed', 'partial', 'failed'].includes(status)) break;
					if (Date.now() + POLL_MS > until || this.getExecutionCancelSignal()?.aborted) break;
					await sleep(POLL_MS);
				}
				await read(item, taskId);
			});
		}
		return [output.flat()];
	}
}

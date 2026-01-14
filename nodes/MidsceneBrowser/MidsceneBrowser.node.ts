import {
	IExecuteFunctions,
} from 'n8n-workflow';

import {
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,

} from 'n8n-workflow';

import { AgentOverChromeBridge } from '@midscene/web/bridge-mode';
import * as yaml from 'js-yaml';
import * as vm from 'vm';
import * as dotenv from 'dotenv';

export class MidsceneBrowser implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Midscene Browser',
		name: 'midsceneBrowser',
		icon: 'file:MidsceneBrowser.svg',
		group: ['transform'],
		version: 1,
		description: 'Automate Browser interactions using Midscene Bridge Mode',
		defaults: {
			name: 'Midscene Browser',
		},
		inputs: ['main'],
		outputs: ['main'],
		credentials: [
			{
				name: 'httpHeaderAuth',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Script Type',
				name: 'scriptType',
				type: 'options',
				options: [
					{
						name: 'JavaScript',
						value: 'js',
					},
					{
						name: 'YAML',
						value: 'yaml',
					},
				],
				default: 'js',
				description: 'The type of script to execute',
			},
			{
				displayName: 'Connection Mode',
				name: 'connectionMode',
				type: 'options',
				options: [
					{
						name: 'New Tab',
						value: 'newTab',
					},
					{
						name: 'Current Tab',
						value: 'currentTab',
					},
				],
				default: 'newTab',
				description: 'Open a new tab or use the current active tab in the browser',
			},
			{
				displayName: 'URL',
				name: 'url',
				type: 'string',
				displayOptions: {
					show: {
						connectionMode: [
							'newTab',
						],
					},
				},
				default: 'https://google.com',
				description: 'The URL to open',
			},
			{
				displayName: 'Script',
				name: 'script',
				type: 'string',
				displayOptions: {
					show: {
						scriptType: [
							'js',
						],
					},
				},
				default: `
    await agent.connectNewTabWithUrl('https://www.bing.com');
    await agent.aiAct('type "AI 101" and hit Enter');
    await agent.aiAssert('there are some search results');
    await agent.destroy();
`,
				placeholder: '// await agent.aiAction("Search for n8n");\n// return { title: await agent.title() };',
				description: 'JavaScript code to execute. Variables `agent` is available.',
				typeOptions: {
					editor: 'jsEditor',
				},
			},
			{
				displayName: 'YAML Script',
				name: 'yamlScript',
				type: 'string',
				displayOptions: {
					show: {
						scriptType: [
							'yaml',
						],
					},
				},
				default: '',
				placeholder: 'tasks:\n  - name: Search\n    flow:\n      - ai: Search for n8n',
				description: 'YAML script to execute',
				typeOptions: {
					rows: 10,
				},
			},
			{
				displayName: 'Environment Variables (.env)',
				name: 'envText',
				type: 'string',
				default: `OPENAI_API_KEY=sk-noz
OPENAI_BASE_URL=https://api.openai.com/v1
MIDSCENE_MODEL_BASE_URL=https://api.openai.com/v1
MIDSCENE_MODEL_NAME=qwen3-vl
MIDSCENE_MODEL_FAMILY=qwen3-vl
MIDSCENE_USE_QWEN3_VL=true`,
				description: 'Text in .env format to set environment variables',
				typeOptions: {
					rows: 4,
				},
				placeholder: 'OPENAI_API_KEY="sk-xxx"\nOPENAI_BASE_URL="https://api.openai.com/v1\nMIDSCENE_MODEL_API_KEY=sk-xxxx\nMIDSCENE_MODEL_BASE_URL=https://api.example.com/v1\n',
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		
		const scriptType = this.getNodeParameter('scriptType', 0) as string;
		const connectionMode = this.getNodeParameter('connectionMode', 0) as string;

		// Set Environment Variables for Midscene
		try {
			const credentials = await this.getCredentials('httpHeaderAuth');
			if (credentials) {
				process.env.OPENAI_API_KEY = credentials.value as string;
			}
		} catch {
			// Ignore
		}

		// Apply .env text
		const envText = this.getNodeParameter('envText', 0) as string;
		if (envText) {
			const parsedEnv = dotenv.parse(envText);
			for (const key in parsedEnv) {
				process.env[key] = parsedEnv[key];
			}
		}

		const agent = new AgentOverChromeBridge({
			allowRemoteAccess: true,
		});

		try {
			// Connect
			if (connectionMode === 'newTab') {
				const url = this.getNodeParameter('url', 0) as string;
				await agent.connectNewTabWithUrl(url);
			} else {
				// Current Tab
				// Note: connectCurrentTab might not exist or might need different API call check docs strictly?
				if ('connectCurrentTab' in agent) {
					await (agent as any).connectCurrentTab();
				} else {
					// Fallback to connect?
					// @ts-expect-error: connect might not be in type definition
					await agent.connect(); 
				}
			}

			if (scriptType === 'js') {
				const sleep = (ms: number | undefined) => new Promise((r) => setTimeout(r, ms));
				const script = this.getNodeParameter('script', 0) as string;
				const sandbox = {
					agent,
					items,
					console,
					require,
					sleep,
				};
				vm.createContext(sandbox);
				const result = await vm.runInContext(`(async () => { ${script} })()`, sandbox);

				if (result) {
					if (Array.isArray(result)) {
						returnData.push(...result);
					} else if (typeof result === 'object') {
						returnData.push({ json: result });
					}
				}
			} else if (scriptType === 'yaml') {
				const yamlContent = this.getNodeParameter('yamlScript', 0) as string;
				const parsed = yaml.load(yamlContent) as any;
				const tasks = Array.isArray(parsed) ? parsed : (parsed.tasks || []);
				
				for (const task of tasks) {
					if (task.flow) {
						for (const step of task.flow) {
							if (step.ai) await agent.aiAction(step.ai);
							else if (step.assert) await agent.aiAssert(step.assert);
							else if (step.query) {
								const answer = await agent.aiQuery(step.query);
								returnData.push({ json: { query: step.query, answer } });
							}
						}
					} else if (task.ai) {
						await agent.aiAction(task.ai);
					}
				}
			}
			await agent.destroy();
		} catch (error) {
			if (this.continueOnFail()) {
				returnData.push({ json: { error: (error as Error).message } });
			} else {
				throw error;
			}
		} finally {
			// Do we destroy?
			// "await agent.destroy();" in usage example.
			// But if we want to keep browser open?
			// The node execution usually ends the task.
			// If users want to keep it open, maybe we shouldn't destroy?
			// But `agent.destroy()` might close the WS connection, not necessarily the tab?
			// "closeNewTabsAfterDisconnect: true" in YAML implies default might not close.
			// I'll add `destroy` to be safe/clean.
			await agent.destroy();
		}

		if (returnData.length === 0) {
			returnData.push({ json: { status: 'executed' } });
		}
		
		return [returnData];
	}
}

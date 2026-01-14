import {
	IExecuteFunctions,
} from 'n8n-workflow';

import {
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeOperationError,
} from 'n8n-workflow';

// Static import for bundling
// Static import for bundling
import { PCAgent, PCDevice, createRemotePCService, type IPCService } from 'klib-midscene-pc';
import { sleep } from "@midscene/core/utils";
import * as yaml from 'js-yaml';
import * as vm from 'vm';
import * as dotenv from 'dotenv';

export class MidscenePC implements INodeType {
    // ... class body ...

	description: INodeTypeDescription = {
		displayName: 'Midscene PC',
		name: 'midscenePc',
		icon: 'file:MidscenePC.svg',
		group: ['transform'],
		version: 1,
		description: 'Automate PC interactions using Midscene AI',
		defaults: {
			name: 'Midscene PC',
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
				displayName: 'Remote URL',
				name: 'remoteUrl',
				type: 'string',
				default: '',
				placeholder: 'http://192.168.1.10:4000',
				description: 'The URL of the remote Midscene PC service',
			},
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
				default: `// https://midscenejs.com/api.html
//sleep, agent, device, items, console, require
await agent.aiAction("Open Chrome");
await sleep(2000);
let dict = await agent.aiQuery({
  time: 'The date and time displayed in the top-left corner as a string',
  userInfo: 'User information in the format {name: string}',
  tableFields: 'An array of table field names, string[]',
  tableDataRecord:
    'Table records in the format {id: string, [fieldName]: string}[]',
});
// console.dir(dict) output in server logs
await agent.aiTap("close button top right");
await agent.aiKeyboardPress("Alt+F4"); //close window
return { status: "done", data: dict };`,
				placeholder: '// await agent.aiAction("Open Chrome");\n// return { status: "done" };',
				description: 'sleep, agent, device, items, console, require are available',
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
				default: `#https://github.com/web-infra-dev/midscene-example
#https://midscenejs.com/automate-with-scripts-in-yaml.html
pc:

tasks:
  - name: login
    flow:
      - aiAct: type 'standard_user' in user name input, type 'secret_sauce' in password, click 'Login'

  - name: extract items info
    flow:
      - aiQuery: >
          {name: string, price: number, actionBtnName: string}[], return item name, price and the action button name on the lower right corner of each item (like 'Remove')
        name: items
      - aiAssert: The price of 'Sauce Labs Fleece Jacket' is 49.99
`,
				placeholder: '- name: Open App\n  flow:\n      - ai: Open Calculator',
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

		// Set Environment Variables for Midscene (OpenAI Key)
		try {
			const credentials = await this.getCredentials('httpHeaderAuth');
			if (credentials) {
				process.env.OPENAI_API_KEY = credentials.value as string;
			}
		} catch {
			// Do nothing - credentials might not be set or needed if env vars are used
		}

		// Apply .env text
		const envText = this.getNodeParameter('envText', 0) as string;
		if (envText) {
			const parsedEnv = dotenv.parse(envText);
			for (const key in parsedEnv) {
				process.env[key] = parsedEnv[key];
			}
		}

		const remoteUrl = this.getNodeParameter('remoteUrl', 0) as string;
		const pcService: IPCService = await createRemotePCService(remoteUrl);

		// Initialize Device and Agent
		const device = new PCDevice({
			pcService: pcService,
			launchOptions: {
				// screenArea: {
				// 	preferManual: false,
				// },
			},
		});

		try {
			await device.launch();
			const agent = new PCAgent(device, {
				generateReport: false,
				autoPrintReportMsg: true
			});

			if (scriptType === 'js') {
				const script = this.getNodeParameter('script', 0) as string;
				
				// Sandbox execution
				const sandbox = {
					sleep,
					agent,
					device,
					items,
					console,
					require, // Risky but often requested for powerful nodes. Maybe restrict? 
					// User requested "n8n javascript code node referencing midscene", 
					// so full capabilities are expected.
				};
				
				vm.createContext(sandbox);
				const result = await vm.runInContext(`(async () => { ${script} })()`, sandbox);
				
				// If script returns data, append to returnData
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
				
				// Assuming standard Midscene YAML structure or a simple list of tasks
				// If it's a list or has 'tasks'
				const tasks = Array.isArray(parsed) ? parsed : (parsed.tasks || []);
				
				if (!Array.isArray(tasks)) {
					throw new NodeOperationError(this.getNode(), 'Invalid YAML format: expected array or object with tasks array.');
				}

				for (const task of tasks) {
					if (task.flow) {
						// Iterate over flow items
						for (const step of task.flow) {
							if (step.ai) {
								await agent.aiAction(step.ai);
							} else if (step.assert) {
								await agent.aiAssert(step.assert);
							} else if (step.query) {
								const answer = await agent.aiQuery(step.query);
								returnData.push({ json: { query: step.query, answer } });
							}
						}
					} else if (task.ai) {
						// Simple list format support
						await agent.aiAction(task.ai);
					}
				}
			}
			await agent.destroy();
			await device.destroy();
		} catch (error) {
			if (this.continueOnFail()) {
				returnData.push({ json: { error: (error as Error).message } });
			} else {
				throw error;
			}
		}

		if (returnData.length === 0) {
			returnData.push({ json: { status: 'executed' } });
		}

		return [returnData];
	}
}

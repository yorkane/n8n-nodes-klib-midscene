const path = require('path');

module.exports = {
	root: true,
	env: {
		node: true,
	},
	extends: [
		'eslint:recommended',
		'plugin:n8n-nodes-base/community',
		'plugin:@typescript-eslint/recommended',
	],
	parser: '@typescript-eslint/parser',
	parserOptions: {
		project: path.resolve(__dirname, 'tsconfig.json'),
		sourceType: 'module',
	},
	plugins: [
		'@typescript-eslint',
	],
	rules: {
		'n8n-nodes-base/node-class-description-icon-not-svg': 'off', // some icons might be png? user has svg though.
		'@typescript-eslint/no-explicit-any': 'off', // common in n8n nodes
		'@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
	},
};

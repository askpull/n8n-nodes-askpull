import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class AskPullApi implements ICredentialType {
	name = 'askPullApi';

	displayName = 'AskPull API';

	icon: Icon = { light: 'file:../icons/askpull.svg', dark: 'file:../icons/askpull.dark.svg' };

	documentationUrl = 'https://askpull.app/en/docs/authentication';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Create a key with a spending cap in the <a href="https://askpull.app/console#/keys">AskPull console</a>',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: { headers: { Authorization: '=Bearer {{$credentials?.apiKey}}' } },
	};

	test: ICredentialTestRequest = {
		request: { baseURL: 'https://api.askpull.app', url: '/v1/me', method: 'GET' },
	};
}

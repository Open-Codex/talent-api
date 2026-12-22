import { ApiProperty } from '@nestjs/swagger';

export class GithubAuthorizeUrlDto {
	@ApiProperty({
		description: 'GitHub OAuth authorization URL to redirect the browser to',
		format: 'uri',
		example:
			'https://github.com/login/oauth/authorize?client_id=abc&redirect_uri=https%3A%2F%2Fapi.opencodex.app%2Fapi%2Fv1%2Fauth%2Fgithub%2Fcallback&state=xyz',
	})
	authorizeUrl!: string;
}

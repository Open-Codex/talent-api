import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Logger,
	Post,
	Query,
	Req,
	Res,
	ServiceUnavailableException,
	UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
	ApiBadRequestResponse,
	ApiBearerAuth,
	ApiFoundResponse,
	ApiOkResponse,
	ApiOperation,
	ApiServiceUnavailableResponse,
	ApiTags,
	ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { ErrorResponseDto } from 'src/common/dto/error-response.dto';
import { MessageResponseDto } from 'src/common/dto/message-response.dto';
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import { GithubAuthorizeUrlDto } from '../dto/github-authorize-url.dto';
import { GithubExchangeDto } from '../dto/github-exchange.dto';
import { TokenResponseDto } from '../dto/token-response.dto';
import { resolveFrontendUrl } from './github-oauth.config';
import { GithubOAuthService } from './github-oauth.service';

export const GITHUB_OAUTH_STATE_COOKIE = 'oct_github_oauth_state';
const STATE_COOKIE_PATH = '/api/v1/auth/github';
const STATE_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;

export function readCookie(
	header: string | undefined,
	name: string,
): string | undefined {
	if (!header) {
		return undefined;
	}

	for (const part of header.split(';')) {
		const [key, ...rest] = part.trim().split('=');

		if (key === name) {
			return decodeURIComponent(rest.join('='));
		}
	}

	return undefined;
}

@ApiTags('Auth')
@Controller('auth/github')
export class GithubOAuthController {
	private readonly logger = new Logger(GithubOAuthController.name);

	constructor(private readonly githubOAuthService: GithubOAuthService) {}

	@Get('login')
	@ApiOperation({
		summary: 'Start GitHub OAuth login',
		operationId: 'startGithubLogin',
	})
	@ApiFoundResponse({
		description: 'Redirects to GitHub authorization',
	})
	login(@Res() res: Response): void {
		try {
			const { authorizeUrl, nonce } =
				this.githubOAuthService.buildLoginRedirect();

			res.cookie(GITHUB_OAUTH_STATE_COOKIE, nonce, {
				httpOnly: true,
				sameSite: 'lax',
				secure: process.env.NODE_ENV === 'production',
				path: STATE_COOKIE_PATH,
				maxAge: STATE_COOKIE_MAX_AGE_MS,
			});
			res.redirect(HttpStatus.FOUND, authorizeUrl);
		} catch (error) {
			if (error instanceof ServiceUnavailableException) {
				res.redirect(
					HttpStatus.FOUND,
					`${resolveFrontendUrl()}/auth/github/callback?error=oauth_not_configured`,
				);
				return;
			}

			throw error;
		}
	}

	@Get('callback')
	@ApiOperation({
		summary: 'Handle the GitHub OAuth callback',
		operationId: 'handleGithubCallback',
	})
	@ApiFoundResponse({
		description: 'Redirects to the frontend with the OAuth result',
	})
	async callback(
		@Query('code') code: string | undefined,
		@Query('state') state: string | undefined,
		@Query('error') error: string | undefined,
		@Req() req: Request,
		@Res() res: Response,
	): Promise<void> {
		let result: { redirectUrl: string; clearStateCookie: boolean };

		try {
			const cookieNonce = readCookie(
				req.headers.cookie,
				GITHUB_OAUTH_STATE_COOKIE,
			);

			result = await this.githubOAuthService.handleCallback({
				code,
				state,
				error,
				cookieNonce,
			});
		} catch (unexpected) {
			// Never let the global exception filter log this URL: it carries the
			// temporary GitHub code in the query string.
			this.logger.error(
				'GitHub OAuth callback failed unexpectedly',
				unexpected instanceof Error ? unexpected.stack : undefined,
			);
			result = {
				redirectUrl: `${resolveFrontendUrl()}/auth/github/callback?error=oauth_failed`,
				clearStateCookie: true,
			};
		}

		if (result.clearStateCookie) {
			res.clearCookie(GITHUB_OAUTH_STATE_COOKIE, { path: STATE_COOKIE_PATH });
		}

		res.redirect(HttpStatus.FOUND, result.redirectUrl);
	}

	@Post('exchange')
	@HttpCode(HttpStatus.OK)
	@ApiOperation({
		summary: 'Exchange a GitHub OAuth redirect code for an access token',
		operationId: 'exchangeGithubCode',
	})
	@ApiOkResponse({
		description: 'Developer authenticated successfully',
		type: TokenResponseDto,
	})
	@ApiBadRequestResponse({
		description: 'Invalid payload',
		type: ErrorResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Invalid or expired exchange code',
		type: ErrorResponseDto,
	})
	exchange(@Body() dto: GithubExchangeDto) {
		return this.githubOAuthService.exchangeCode(dto.code);
	}

	@Post('link')
	@UseGuards(JwtAuthGuard)
	@HttpCode(HttpStatus.OK)
	@ApiBearerAuth()
	@ApiOperation({
		summary: 'Start linking a GitHub account to the current developer',
		operationId: 'startGithubLink',
	})
	@ApiOkResponse({
		description: 'GitHub authorization URL',
		type: GithubAuthorizeUrlDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	@ApiServiceUnavailableResponse({
		description: 'GitHub OAuth is not configured',
		type: ErrorResponseDto,
	})
	startLink(
		@CurrentUser() user: AuthenticatedUser,
		@Res({ passthrough: true }) res: Response,
	) {
		const { authorizeUrl, nonce } = this.githubOAuthService.buildLinkRedirect(
			user.userId,
		);

		res.cookie(GITHUB_OAUTH_STATE_COOKIE, nonce, {
			httpOnly: true,
			sameSite: 'lax',
			secure: process.env.NODE_ENV === 'production',
			path: STATE_COOKIE_PATH,
			maxAge: STATE_COOKIE_MAX_AGE_MS,
		});

		return { authorizeUrl };
	}

	@Delete('link')
	@UseGuards(JwtAuthGuard)
	@HttpCode(HttpStatus.OK)
	@ApiBearerAuth()
	@ApiOperation({
		summary: 'Unlink the GitHub account from the current developer',
		operationId: 'unlinkGithubAccount',
	})
	@ApiOkResponse({
		description: 'GitHub account unlinked',
		type: MessageResponseDto,
	})
	@ApiUnauthorizedResponse({
		description: 'Missing or invalid token',
		type: ErrorResponseDto,
	})
	unlink(@CurrentUser() user: AuthenticatedUser) {
		return this.githubOAuthService.unlinkGithub(user.userId);
	}
}

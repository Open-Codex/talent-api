import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtModule } from '@nestjs/jwt';
import { JwtStrategy } from './strategies/jwt.strategy';
import { ConfigService } from '@nestjs/config';
import { GithubApiClient } from './github/github-api.client';
import { GithubOAuthController } from './github/github-oauth.controller';
import { GithubOAuthService } from './github/github-oauth.service';
import { GithubOAuthStateService } from './github/github-oauth-state.service';

@Module({
	controllers: [AuthController, GithubOAuthController],
	providers: [
		AuthService,
		JwtStrategy,
		GithubOAuthStateService,
		GithubApiClient,
		GithubOAuthService,
	],
	imports: [
		JwtModule.registerAsync({
			inject: [ConfigService],
			useFactory: (ConfigService: ConfigService) => ({
				secret: ConfigService.get<string>('JWT_SECRET_KEY'),
				signOptions: {
					expiresIn: '7d',
				},
			}),
		}),
	],
})
export class AuthModule {}

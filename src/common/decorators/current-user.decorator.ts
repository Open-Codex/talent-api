import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

export const CurrentUser = createParamDecorator(
	(data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
		const request = ctx
			.switchToHttp()
			.getRequest<{ user: AuthenticatedUser }>();
		return request.user;
	},
);

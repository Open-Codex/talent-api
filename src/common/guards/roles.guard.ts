import {
	CanActivate,
	ExecutionContext,
	ForbiddenException,
	Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

@Injectable()
export class RolesGuard implements CanActivate {
	constructor(private reflector: Reflector) {}

	canActivate(context: ExecutionContext): boolean {
		const requiredRole = this.reflector.get<UserRole>(
			ROLES_KEY,
			context.getHandler(),
		);

		if (!requiredRole) return true;

		const request = context
			.switchToHttp()
			.getRequest<{ user?: AuthenticatedUser }>();
		const user = request.user;

		if (!user || user.systemRole !== requiredRole) {
			throw new ForbiddenException('Access denied');
		}

		return true;
	}
}

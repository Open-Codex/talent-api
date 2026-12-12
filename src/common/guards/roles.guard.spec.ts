import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
	let guard: RolesGuard;

	const reflectorMock = {
		get: jest.fn<UserRole | undefined, [string, unknown]>(),
	};

	const contextFor = (
		user?: AuthenticatedUser,
		handler: () => unknown = jest.fn(),
	): ExecutionContext =>
		({
			getHandler: () => handler,
			switchToHttp: () => ({
				getRequest: () => ({ user }),
			}),
		}) as unknown as ExecutionContext;

	const adminUser: AuthenticatedUser = {
		userId: 'user-1',
		email: 'admin@example.com',
		systemRole: 'ADMIN',
	};

	beforeEach(() => {
		jest.resetAllMocks();
		guard = new RolesGuard(reflectorMock as unknown as Reflector);
	});

	it('allows the request when the route has no required role', () => {
		reflectorMock.get.mockReturnValue(undefined);
		const handler = jest.fn();

		expect(guard.canActivate(contextFor(undefined, handler))).toBe(true);
		expect(reflectorMock.get).toHaveBeenCalledWith(ROLES_KEY, handler);
	});

	it('allows the request when the user has the required role', () => {
		reflectorMock.get.mockReturnValue('ADMIN');

		expect(guard.canActivate(contextFor(adminUser))).toBe(true);
	});

	it('rejects the request when the user has a different role', () => {
		reflectorMock.get.mockReturnValue('ADMIN');

		const context = contextFor({ ...adminUser, systemRole: 'USER' });

		expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
		expect(() => guard.canActivate(context)).toThrow('Access denied');
	});

	it('rejects the request when there is no authenticated user', () => {
		reflectorMock.get.mockReturnValue('ADMIN');

		expect(() => guard.canActivate(contextFor())).toThrow(ForbiddenException);
	});
});

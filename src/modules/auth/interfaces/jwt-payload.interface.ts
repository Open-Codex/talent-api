import type { UserRole } from '@prisma/client';

export interface JwtPayload {
	sub: string;
	email: string;
	systemRole: UserRole;
}

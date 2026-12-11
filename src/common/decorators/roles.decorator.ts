import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '@prisma/client';

export const ROLES_KEY = 'role';

export const Roles = (role: UserRole) => SetMetadata(ROLES_KEY, role);

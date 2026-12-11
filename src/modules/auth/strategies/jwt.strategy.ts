import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { AuthenticatedUser } from 'src/common/interfaces/authenticated-user.interface';
import type { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
	constructor() {
		super({
			jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
			secretOrKey: process.env.JWT_SECRET_KEY as string,
		});
	}

	validate(payload: JwtPayload): AuthenticatedUser {
		return {
			userId: payload.sub,
			email: payload.email,
			systemRole: payload.systemRole,
		};
	}
}

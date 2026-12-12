import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import type { Seniority, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from 'src/prisma/prisma.service';
import { AuthService } from './auth.service';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { JwtPayload } from './interfaces/jwt-payload.interface';

interface DeveloperRecord {
	id: string;
	email: string;
	passwordHash: string;
	systemRole: UserRole;
}

type CreatedDeveloper = Pick<DeveloperRecord, 'id' | 'email' | 'systemRole'>;

interface RegisterCreateArgs {
	data: {
		email: string;
		passwordHash: string;
		name: string;
		username: string;
		seniority: Seniority;
		role: string;
		experienceYears: number;
		avatarStyle: string;
		avatarSeed: string;
		status: string;
	};
}

interface FindFirstArgs {
	where: { OR: Array<{ email: string } | { username: string }> };
	select: { id: boolean };
}

describe('AuthService', () => {
	let service: AuthService;

	const prismaMock = {
		developer: {
			findFirst: jest.fn<Promise<{ id: string } | null>, [FindFirstArgs]>(),
			findUnique: jest.fn<
				Promise<DeveloperRecord | null>,
				[{ where: { email: string } }]
			>(),
			create: jest.fn<Promise<CreatedDeveloper>, [RegisterCreateArgs]>(),
		},
	};

	const jwtMock = {
		sign: jest.fn<string, [JwtPayload]>(),
	};

	const registerDto: RegisterDto = {
		email: 'ada@example.com',
		password: 'secret123',
		name: 'Ada Lovelace',
		username: 'ada',
		seniority: 'JUNIOR',
		role: 'Frontend Developer',
	};

	const validPassword = 'secret123';
	let passwordHash: string;

	beforeAll(async () => {
		passwordHash = await bcrypt.hash(validPassword, 10);
	});

	beforeEach(async () => {
		jest.resetAllMocks();

		const module: TestingModule = await Test.createTestingModule({
			providers: [
				AuthService,
				{ provide: PrismaService, useValue: prismaMock },
				{ provide: JwtService, useValue: jwtMock },
			],
		}).compile();

		service = module.get<AuthService>(AuthService);
	});

	describe('register', () => {
		it('hashes the password, creates the developer and signs a token', async () => {
			prismaMock.developer.findFirst.mockResolvedValue(null);
			prismaMock.developer.create.mockResolvedValue({
				id: 'user-1',
				email: registerDto.email,
				systemRole: 'USER',
			});
			jwtMock.sign.mockReturnValue('signed-token');

			const result = await service.register(registerDto);

			const createArgs = prismaMock.developer.create.mock.calls[0][0];

			expect(prismaMock.developer.findFirst).toHaveBeenCalledWith({
				where: {
					OR: [
						{ email: registerDto.email },
						{ username: registerDto.username },
					],
				},
				select: { id: true },
			});
			expect(createArgs.data).toMatchObject({
				email: registerDto.email,
				name: registerDto.name,
				username: registerDto.username,
				seniority: registerDto.seniority,
				role: registerDto.role,
				experienceYears: 0,
				avatarStyle: 'GEOMETRIC',
				avatarSeed: registerDto.username,
				status: 'AVAILABLE',
			});
			expect(createArgs.data.passwordHash).not.toBe(registerDto.password);
			await expect(
				bcrypt.compare(registerDto.password, createArgs.data.passwordHash),
			).resolves.toBe(true);
			expect(jwtMock.sign).toHaveBeenCalledWith({
				sub: 'user-1',
				email: registerDto.email,
				systemRole: 'USER',
			});
			expect(result).toEqual({ access_token: 'signed-token' });
		});

		it('rejects an email that is already registered', async () => {
			prismaMock.developer.findFirst.mockResolvedValue({ id: 'existing' });

			await expect(service.register(registerDto)).rejects.toBeInstanceOf(
				ConflictException,
			);
			expect(prismaMock.developer.create).not.toHaveBeenCalled();
			expect(jwtMock.sign).not.toHaveBeenCalled();
		});

		it('rejects a username that is already registered', async () => {
			prismaMock.developer.findFirst.mockResolvedValue({ id: 'existing' });

			await expect(
				service.register({ ...registerDto, email: 'another@example.com' }),
			).rejects.toBeInstanceOf(ConflictException);
			expect(prismaMock.developer.create).not.toHaveBeenCalled();
		});
	});

	describe('login', () => {
		const loginDto: LoginDto = {
			email: registerDto.email,
			password: validPassword,
		};

		it('returns a signed token for valid credentials', async () => {
			prismaMock.developer.findUnique.mockResolvedValue({
				id: 'user-1',
				email: registerDto.email,
				passwordHash,
				systemRole: 'USER',
			});
			jwtMock.sign.mockReturnValue('signed-token');

			const result = await service.login(loginDto);

			expect(prismaMock.developer.findUnique).toHaveBeenCalledWith({
				where: { email: registerDto.email },
			});
			expect(jwtMock.sign).toHaveBeenCalledWith({
				sub: 'user-1',
				email: registerDto.email,
				systemRole: 'USER',
			});
			expect(result).toEqual({ access_token: 'signed-token' });
		});

		it('rejects an unknown email with the generic credentials error', async () => {
			prismaMock.developer.findUnique.mockResolvedValue(null);

			await expect(service.login(loginDto)).rejects.toBeInstanceOf(
				UnauthorizedException,
			);
			await expect(service.login(loginDto)).rejects.toThrow(
				'Invalid credentials',
			);
		});

		it('rejects a wrong password with the same generic error', async () => {
			prismaMock.developer.findUnique.mockResolvedValue({
				id: 'user-1',
				email: registerDto.email,
				passwordHash,
				systemRole: 'USER',
			});

			await expect(
				service.login({ ...loginDto, password: 'wrong-password' }),
			).rejects.toBeInstanceOf(UnauthorizedException);
			await expect(
				service.login({ ...loginDto, password: 'wrong-password' }),
			).rejects.toThrow('Invalid credentials');
		});
	});
});

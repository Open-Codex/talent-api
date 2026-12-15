import {
	BadRequestException,
	ConflictException,
	ForbiddenException,
	HttpException,
	Logger,
	NotFoundException,
	UnauthorizedException,
	type ArgumentsHost,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { HttpExceptionFilter } from './http-exception.filter';

describe('HttpExceptionFilter', () => {
	let filter: HttpExceptionFilter;
	let status: jest.Mock<unknown, [number]>;
	let json: jest.Mock<unknown, [Record<string, unknown>]>;
	let host: ArgumentsHost;
	let loggerError: jest.SpyInstance;

	beforeEach(() => {
		filter = new HttpExceptionFilter();
		const response = {
			status: jest.fn<unknown, [number]>(),
			json: jest.fn<unknown, [Record<string, unknown>]>(),
		};

		status = response.status;
		json = response.json;
		status.mockReturnValue(response);
		json.mockReturnValue(response);

		host = {
			switchToHttp: () => ({
				getResponse: () => response,
				getRequest: () => ({ method: 'GET', url: '/api/v1/test' }),
			}),
		} as unknown as ArgumentsHost;
		loggerError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
	});

	afterEach(() => {
		loggerError.mockRestore();
	});

	const getBody = (exception: unknown): Record<string, unknown> => {
		filter.catch(exception, host);
		return json.mock.calls[0][0];
	};

	it('keeps the HTTP status and message of an HttpException and adds the stable code', () => {
		const body = getBody(new NotFoundException('Developer not found'));

		expect(status).toHaveBeenCalledWith(404);
		expect(body).toEqual({
			statusCode: 404,
			message: 'Developer not found',
			error: 'Not Found',
			code: 'NOT_FOUND',
		});
	});

	it('preserves validation message arrays and maps 400 to VALIDATION_ERROR', () => {
		const body = getBody(
			new BadRequestException({
				message: ['email must be an email', 'name must not be blank'],
				error: 'Bad Request',
				statusCode: 400,
			}),
		);

		expect(status).toHaveBeenCalledWith(400);
		expect(body).toEqual({
			statusCode: 400,
			message: ['email must be an email', 'name must not be blank'],
			error: 'Bad Request',
			code: 'VALIDATION_ERROR',
		});
	});

	it.each([
		[new UnauthorizedException('Invalid credentials'), 401, 'UNAUTHORIZED'],
		[new ForbiddenException('Access denied'), 403, 'FORBIDDEN'],
		[new ConflictException('Skill already exists'), 409, 'CONFLICT'],
	])(
		'maps %#: %p to status %i with code %s',
		(exception, expectedStatus, expectedCode) => {
			const body = getBody(exception);

			expect(status).toHaveBeenCalledWith(expectedStatus);
			expect(body).toMatchObject({
				statusCode: expectedStatus,
				code: expectedCode,
			});
			expect(typeof body.message).toBe('string');
			expect(typeof body.error).toBe('string');
		},
	);

	it('normalizes the throttler 429 response and maps it to RATE_LIMITED', () => {
		const body = getBody(new ThrottlerException());

		expect(status).toHaveBeenCalledWith(429);
		expect(body).toMatchObject({
			statusCode: 429,
			error: 'Too Many Requests',
			code: 'RATE_LIMITED',
		});
		expect(typeof body.message).toBe('string');
	});

	it('maps an unmapped status to the HTTP_ERROR fallback code', () => {
		const body = getBody(new HttpException('Method Not Allowed', 405));

		expect(status).toHaveBeenCalledWith(405);
		expect(body).toEqual({
			statusCode: 405,
			message: 'Method Not Allowed',
			error: 'Method Not Allowed',
			code: 'HTTP_ERROR',
		});
	});

	it('returns a generic 500 without leaking details of an unexpected error', () => {
		const body = getBody(new Error('connect failed: password=super-secret'));

		expect(status).toHaveBeenCalledWith(500);
		expect(body).toEqual({
			statusCode: 500,
			message: 'Internal server error',
			error: 'Internal Server Error',
			code: 'INTERNAL_ERROR',
		});
		expect(JSON.stringify(body)).not.toContain('super-secret');
		expect(loggerError).toHaveBeenCalled();
	});
});

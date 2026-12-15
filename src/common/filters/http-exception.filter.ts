import {
	ArgumentsHost,
	Catch,
	ExceptionFilter,
	HttpException,
	HttpStatus,
	Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { ApiErrorCode } from '../dto/error-response.dto';

const STATUS_ERROR_CODES: Record<number, ApiErrorCode> = {
	[HttpStatus.BAD_REQUEST]: ApiErrorCode.VALIDATION_ERROR,
	[HttpStatus.UNAUTHORIZED]: ApiErrorCode.UNAUTHORIZED,
	[HttpStatus.FORBIDDEN]: ApiErrorCode.FORBIDDEN,
	[HttpStatus.NOT_FOUND]: ApiErrorCode.NOT_FOUND,
	[HttpStatus.CONFLICT]: ApiErrorCode.CONFLICT,
	[HttpStatus.TOO_MANY_REQUESTS]: ApiErrorCode.RATE_LIMITED,
	[HttpStatus.INTERNAL_SERVER_ERROR]: ApiErrorCode.INTERNAL_ERROR,
};

const SERVER_ERROR_MIN_STATUS = 500;

function resolveErrorCode(status: number): ApiErrorCode {
	const mapped = STATUS_ERROR_CODES[status];

	if (mapped !== undefined) {
		return mapped;
	}

	return status >= SERVER_ERROR_MIN_STATUS
		? ApiErrorCode.INTERNAL_ERROR
		: ApiErrorCode.HTTP_ERROR;
}

function resolveMessage(exception: HttpException): string | string[] {
	const response: unknown = exception.getResponse();

	if (typeof response === 'string') {
		return response;
	}

	if (typeof response === 'object' && response !== null) {
		const { message } = response as { message?: unknown };

		if (typeof message === 'string') {
			return message;
		}

		if (
			Array.isArray(message) &&
			message.every((item: unknown): item is string => typeof item === 'string')
		) {
			return message;
		}
	}

	return STATUS_CODES[exception.getStatus()] ?? 'Error';
}

/**
 * Normalizes every error response to the documented stable shape:
 * `{ statusCode, message, error, code }`. Known HTTP exceptions keep their
 * status and message; unexpected errors return a generic 500 without leaking
 * internal details and are logged server-side with their stack.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
	private readonly logger = new Logger(HttpExceptionFilter.name);

	catch(exception: unknown, host: ArgumentsHost): void {
		const context = host.switchToHttp();
		const response = context.getResponse<Response>();
		const request = context.getRequest<Request>();

		const isHttpException = exception instanceof HttpException;
		const status = isHttpException
			? exception.getStatus()
			: HttpStatus.INTERNAL_SERVER_ERROR;
		const error = STATUS_CODES[status] ?? 'Error';
		const message = isHttpException
			? resolveMessage(exception)
			: 'Internal server error';

		if (!isHttpException || status >= SERVER_ERROR_MIN_STATUS) {
			const detail =
				exception instanceof Error ? exception.stack : String(exception);

			this.logger.error(
				`${request.method} ${request.url} failed with status ${status}`,
				detail,
			);
		}

		response.status(status).json({
			statusCode: status,
			message,
			error,
			code: isHttpException
				? resolveErrorCode(status)
				: ApiErrorCode.INTERNAL_ERROR,
		});
	}
}

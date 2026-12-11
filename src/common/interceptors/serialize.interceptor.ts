import {
	CallHandler,
	ExecutionContext,
	NestInterceptor,
	Type,
	UseInterceptors,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

interface PaginatedResult {
	data: unknown[];
	[key: string]: unknown;
}

function isPaginatedResult(value: unknown): value is PaginatedResult {
	return (
		typeof value === 'object' &&
		value !== null &&
		'data' in value &&
		Array.isArray(value.data)
	);
}

export function Serialize<T>(dto: Type<T>) {
	return UseInterceptors(new SerializeInterceptor(dto));
}

export class SerializeInterceptor<T> implements NestInterceptor {
	constructor(private readonly dto: Type<T>) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		return next.handle().pipe(
			map((data: unknown) => {
				// Pagination Case
				if (isPaginatedResult(data)) {
					return {
						...data,
						data: plainToInstance(this.dto, data.data, {
							excludeExtraneousValues: true,
						}),
					};
				}

				// Basic Case
				return plainToInstance(this.dto, data, {
					excludeExtraneousValues: true,
				});
			}),
		);
	}
}

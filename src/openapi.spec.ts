import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type {
	OpenAPIObject,
	OperationObject,
	ReferenceObject,
	ResponseObject,
	SchemaObject,
} from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp, createOpenApiDocument } from './app.setup';
import { PrismaService } from './prisma/prisma.service';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

const API_PREFIX = '/api/v1';

const EXPECTED_OPERATIONS: Record<string, string> = {
	[`GET ${API_PREFIX}`]: '200',
	[`POST ${API_PREFIX}/auth/register`]: '201',
	[`POST ${API_PREFIX}/auth/login`]: '200',
	[`GET ${API_PREFIX}/auth/github/login`]: '302',
	[`GET ${API_PREFIX}/auth/github/callback`]: '302',
	[`POST ${API_PREFIX}/auth/github/exchange`]: '200',
	[`POST ${API_PREFIX}/auth/github/link`]: '200',
	[`DELETE ${API_PREFIX}/auth/github/link`]: '200',
	[`GET ${API_PREFIX}/developer`]: '200',
	[`GET ${API_PREFIX}/developer/featured`]: '200',
	[`GET ${API_PREFIX}/developer/me`]: '200',
	[`GET ${API_PREFIX}/developer/{username}`]: '200',
	[`PATCH ${API_PREFIX}/developer/me`]: '200',
	[`PATCH ${API_PREFIX}/developer/{id}/featured`]: '200',
	[`POST ${API_PREFIX}/skill`]: '201',
	[`GET ${API_PREFIX}/skill`]: '200',
	[`PATCH ${API_PREFIX}/skill/{id}`]: '200',
	[`DELETE ${API_PREFIX}/skill/{id}`]: '200',
	[`POST ${API_PREFIX}/skill/me`]: '201',
	[`POST ${API_PREFIX}/project`]: '201',
	[`GET ${API_PREFIX}/project/me`]: '200',
	[`GET ${API_PREFIX}/project/{id}`]: '200',
	[`PATCH ${API_PREFIX}/project/{id}`]: '200',
	[`DELETE ${API_PREFIX}/project/{id}`]: '200',
	[`GET ${API_PREFIX}/cv`]: '200',
	[`GET ${API_PREFIX}/cv/{id}`]: '200',
	[`POST ${API_PREFIX}/cv`]: '201',
	[`PATCH ${API_PREFIX}/cv/{id}`]: '200',
	[`DELETE ${API_PREFIX}/cv/{id}`]: '200',
};

const EXPECTED_BODY_OPERATIONS = [
	`POST ${API_PREFIX}/auth/register`,
	`POST ${API_PREFIX}/auth/login`,
	`POST ${API_PREFIX}/auth/github/exchange`,
	`PATCH ${API_PREFIX}/developer/me`,
	`PATCH ${API_PREFIX}/developer/{id}/featured`,
	`POST ${API_PREFIX}/skill`,
	`PATCH ${API_PREFIX}/skill/{id}`,
	`POST ${API_PREFIX}/skill/me`,
	`POST ${API_PREFIX}/project`,
	`PATCH ${API_PREFIX}/project/{id}`,
	`POST ${API_PREFIX}/cv`,
	`PATCH ${API_PREFIX}/cv/{id}`,
];

const EXPECTED_SECURED_OPERATIONS = [
	`POST ${API_PREFIX}/auth/github/link`,
	`DELETE ${API_PREFIX}/auth/github/link`,
	`GET ${API_PREFIX}/developer/me`,
	`PATCH ${API_PREFIX}/developer/me`,
	`PATCH ${API_PREFIX}/developer/{id}/featured`,
	`POST ${API_PREFIX}/skill`,
	`PATCH ${API_PREFIX}/skill/{id}`,
	`DELETE ${API_PREFIX}/skill/{id}`,
	`POST ${API_PREFIX}/skill/me`,
	`POST ${API_PREFIX}/project`,
	`GET ${API_PREFIX}/project/me`,
	`GET ${API_PREFIX}/project/{id}`,
	`PATCH ${API_PREFIX}/project/{id}`,
	`DELETE ${API_PREFIX}/project/{id}`,
	`GET ${API_PREFIX}/cv`,
	`GET ${API_PREFIX}/cv/{id}`,
	`POST ${API_PREFIX}/cv`,
	`PATCH ${API_PREFIX}/cv/{id}`,
	`DELETE ${API_PREFIX}/cv/{id}`,
];

interface CollectedOperation {
	key: string;
	operation: OperationObject;
}

function collectOperations(document: OpenAPIObject): CollectedOperation[] {
	const operations: CollectedOperation[] = [];

	for (const [path, pathItem] of Object.entries(document.paths)) {
		for (const method of HTTP_METHODS) {
			const operation = pathItem[method];

			if (operation) {
				operations.push({ key: `${method.toUpperCase()} ${path}`, operation });
			}
		}
	}

	return operations;
}

function resolveSchema(
	document: OpenAPIObject,
	schema: SchemaObject | ReferenceObject,
): SchemaObject {
	if ('$ref' in schema) {
		const prefix = '#/components/schemas/';
		const name = schema.$ref.startsWith(prefix)
			? schema.$ref.slice(prefix.length)
			: '';
		const resolved = document.components?.schemas?.[name];

		if (!resolved) {
			throw new Error(`Unresolved schema reference: ${schema.$ref}`);
		}

		return resolveSchema(document, resolved);
	}

	return schema;
}

function isSuccessResponseCode(code: string): boolean {
	return code.startsWith('2') || code === '302';
}

function successResponses(
	operation: OperationObject,
): Array<[string, ResponseObject]> {
	const responses: Array<[string, ResponseObject]> = [];

	for (const [code, response] of Object.entries(operation.responses ?? {})) {
		if (response && isSuccessResponseCode(code) && !('$ref' in response)) {
			responses.push([code, response]);
		}
	}

	return responses;
}

function successResponseSchema(
	document: OpenAPIObject,
	key: string,
	code: string,
): SchemaObject {
	const operation = collectOperations(document).find(
		(candidate) => candidate.key === key,
	)?.operation;

	if (!operation) {
		throw new Error(`Missing operation: ${key}`);
	}

	const response = successResponses(operation).find(
		([status]) => status === code,
	)?.[1];
	const schema = response?.content?.['application/json']?.schema;

	if (!schema) {
		throw new Error(`Missing JSON schema: ${key} ${code}`);
	}

	return resolveSchema(document, schema);
}

function requestBodySchema(document: OpenAPIObject, key: string): SchemaObject {
	const operation = collectOperations(document).find(
		(candidate) => candidate.key === key,
	)?.operation;
	const requestBody = operation?.requestBody;

	if (!requestBody || '$ref' in requestBody) {
		throw new Error(`Missing request body: ${key}`);
	}

	const schema = requestBody.content?.['application/json']?.schema;

	if (!schema) {
		throw new Error(`Missing JSON request schema: ${key}`);
	}

	return resolveSchema(document, schema);
}

describe('OpenAPI document', () => {
	let app: NestExpressApplication;
	let document: OpenAPIObject;

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [AppModule],
		})
			.overrideProvider(PrismaService)
			.useValue({})
			.compile();

		app = moduleRef.createNestApplication<NestExpressApplication>();
		configureApp(app);
		document = createOpenApiDocument(app);
	});

	afterAll(async () => {
		await app.close();
	});

	it('documents every API operation', () => {
		const keys = collectOperations(document)
			.map(({ key }) => key)
			.sort();

		expect(keys).toEqual(Object.keys(EXPECTED_OPERATIONS).sort());
	});

	it('gives every operation a summary and a unique operationId', () => {
		const operations = collectOperations(document);
		const operationIds = operations.map(
			({ operation }) => operation.operationId,
		);

		for (const { key, operation } of operations) {
			expect({ key, summary: typeof operation.summary }).toEqual({
				key,
				summary: 'string',
			});
			expect(operation.summary?.trim()).not.toBe('');
			expect({ key, operationId: typeof operation.operationId }).toEqual({
				key,
				operationId: 'string',
			});
			expect(operation.operationId?.trim()).not.toBe('');
		}

		expect(new Set(operationIds).size).toBe(operationIds.length);
	});

	it('declares a success response for every operation', () => {
		for (const { key, operation } of collectOperations(document)) {
			const codes = successResponses(operation).map(([code]) => code);

			expect({ key, hasSuccess: codes.length > 0 }).toEqual({
				key,
				hasSuccess: true,
			});
		}
	});

	it('documents the success status the handler returns', () => {
		for (const { key, operation } of collectOperations(document)) {
			const codes = successResponses(operation).map(([code]) => code);

			expect({ key, codes }).toEqual({
				key,
				codes: [EXPECTED_OPERATIONS[key]],
			});
		}
	});

	it('documents exactly the operations that receive a request body', () => {
		const withBody = collectOperations(document)
			.filter(({ operation }) => operation.requestBody !== undefined)
			.map(({ key }) => key)
			.sort();

		expect(withBody).toEqual([...EXPECTED_BODY_OPERATIONS].sort());
	});

	it('documents non-empty request body schemas', () => {
		for (const { key, operation } of collectOperations(document)) {
			const requestBody = operation.requestBody;

			if (!requestBody || '$ref' in requestBody) {
				continue;
			}

			for (const [mediaType, media] of Object.entries(requestBody.content)) {
				const schema = media.schema
					? resolveSchema(document, media.schema)
					: undefined;

				expect({
					key,
					mediaType,
					hasProperties: Object.keys(schema?.properties ?? {}).length > 0,
				}).toEqual({ key, mediaType, hasProperties: true });
			}
		}
	});

	it('allows clearing skills with an empty array on POST /skill/me', () => {
		const schema = requestBodySchema(document, `POST ${API_PREFIX}/skill/me`);
		const skillsSchema = schema.properties?.skills as SchemaObject | undefined;

		expect(skillsSchema?.type).toBe('array');
		expect(skillsSchema?.minItems).toBeUndefined();
	});

	it('documents non-empty success response schemas', () => {
		for (const { key, operation } of collectOperations(document)) {
			for (const [code, response] of successResponses(operation)) {
				for (const [mediaType, media] of Object.entries(
					response.content ?? {},
				)) {
					const schema = media.schema
						? resolveSchema(document, media.schema)
						: undefined;
					const hasSchemaContent =
						Object.keys(schema?.properties ?? {}).length > 0 ||
						schema?.type !== undefined ||
						schema?.items !== undefined;

					expect({ key, code, mediaType, hasSchemaContent }).toEqual({
						key,
						code,
						mediaType,
						hasSchemaContent: true,
					});
				}
			}
		}
	});

	it('excludes email from the public profile schema but keeps it on the own profile', () => {
		const publicProfile = successResponseSchema(
			document,
			`GET ${API_PREFIX}/developer/{username}`,
			'200',
		);
		const ownProfile = successResponseSchema(
			document,
			`GET ${API_PREFIX}/developer/me`,
			'200',
		);

		expect(publicProfile.properties).not.toHaveProperty('email');
		expect(ownProfile.properties).toHaveProperty('email');
	});

	it('documents the featured limit bounds and 400 response', () => {
		const operation = collectOperations(document).find(
			({ key }) => key === `GET ${API_PREFIX}/developer/featured`,
		)?.operation;
		const parameter = operation?.parameters?.find(
			(candidate) => 'name' in candidate && candidate.name === 'limit',
		);

		expect(operation?.responses).toHaveProperty('400');
		expect(parameter).toMatchObject({
			name: 'limit',
			in: 'query',
			schema: {
				minimum: 1,
				maximum: 50,
				default: 6,
				example: 6,
			},
		});
	});

	it('documents the remoteOk filter on the developer list', () => {
		const operation = collectOperations(document).find(
			({ key }) => key === `GET ${API_PREFIX}/developer`,
		)?.operation;
		const parameter = operation?.parameters?.find(
			(candidate) => 'name' in candidate && candidate.name === 'remoteOk',
		);

		expect(parameter).toMatchObject({
			name: 'remoteOk',
			in: 'query',
			schema: {
				type: 'boolean',
				example: true,
			},
		});
	});

	it('documents the search filter on the developer list', () => {
		const operation = collectOperations(document).find(
			({ key }) => key === `GET ${API_PREFIX}/developer`,
		)?.operation;
		const parameter = operation?.parameters?.find(
			(candidate) => 'name' in candidate && candidate.name === 'search',
		);

		expect(parameter).toMatchObject({
			name: 'search',
			in: 'query',
			schema: {
				type: 'string',
				example: 'Ada',
			},
		});
	});

	it('documents the availability status enum on the profile update payload', () => {
		const schema = requestBodySchema(
			document,
			`PATCH ${API_PREFIX}/developer/me`,
		);
		const statusSchema = schema.properties?.status as SchemaObject | undefined;

		expect(statusSchema).toMatchObject({
			enum: ['AVAILABLE', 'BUSY', 'UNAVAILABLE'],
			example: 'AVAILABLE',
		});
	});

	it('documents the 400 response for malformed project ids', () => {
		for (const method of ['GET', 'PATCH', 'DELETE']) {
			const operation = collectOperations(document).find(
				({ key }) => key === `${method} ${API_PREFIX}/project/{id}`,
			)?.operation;

			expect({
				method,
				hasBadRequest: operation?.responses?.['400'] !== undefined,
			}).toEqual({ method, hasBadRequest: true });
		}
	});

	it('documents the admin featured toggle contract', () => {
		const key = `PATCH ${API_PREFIX}/developer/{id}/featured`;
		const operation = collectOperations(document).find(
			(candidate) => candidate.key === key,
		)?.operation;
		const schema = requestBodySchema(document, key);
		const featuredSchema = schema.properties?.featured as
			SchemaObject | undefined;

		expect(schema.required).toContain('featured');
		expect(featuredSchema).toMatchObject({
			type: 'boolean',
			example: true,
		});
		for (const code of ['200', '400', '401', '403', '404']) {
			expect({
				code,
				documented: operation?.responses?.[code] !== undefined,
			}).toEqual({
				code,
				documented: true,
			});
		}
		expect(operation?.parameters).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					name: 'id',
					in: 'path',
					required: true,
				}),
			]),
		);
	});

	it('documents the admin skill update and delete contracts', () => {
		const updateKey = `PATCH ${API_PREFIX}/skill/{id}`;
		const deleteKey = `DELETE ${API_PREFIX}/skill/{id}`;
		const updateOperation = collectOperations(document).find(
			(candidate) => candidate.key === updateKey,
		)?.operation;
		const deleteOperation = collectOperations(document).find(
			(candidate) => candidate.key === deleteKey,
		)?.operation;
		const schema = requestBodySchema(document, updateKey);
		const nameSchema = schema.properties?.name as SchemaObject | undefined;
		const categorySchema = schema.properties?.category as
			SchemaObject | undefined;

		expect(schema.required).toBeUndefined();
		expect(nameSchema).toBeDefined();
		expect(categorySchema).toMatchObject({
			enum: ['LANGUAGE', 'FRAMEWORK', 'TOOL', 'DATABASE', 'CLOUD'],
		});
		for (const code of ['200', '400', '401', '403', '404', '409']) {
			expect({
				code,
				documented: updateOperation?.responses?.[code] !== undefined,
			}).toEqual({ code, documented: true });
		}
		for (const code of ['200', '400', '401', '403', '404']) {
			expect({
				code,
				documented: deleteOperation?.responses?.[code] !== undefined,
			}).toEqual({ code, documented: true });
		}
		expect(deleteOperation?.requestBody).toBeUndefined();
		for (const operation of [updateOperation, deleteOperation]) {
			expect(operation?.parameters).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						name: 'id',
						in: 'path',
						required: true,
					}),
				]),
			);
		}
	});

	it('marks exactly the operations that require bearer authentication', () => {
		const secured = collectOperations(document)
			.filter(
				({ operation }) =>
					Array.isArray(operation.security) &&
					operation.security.some(
						(requirement) => requirement['bearer'] !== undefined,
					),
			)
			.map(({ key }) => key)
			.sort();

		expect(secured).toEqual([...EXPECTED_SECURED_OPERATIONS].sort());
	});

	it('has no empty component schemas', () => {
		const schemas = document.components?.schemas ?? {};
		const names = Object.keys(schemas);

		expect(names.length).toBeGreaterThan(0);

		for (const [name, schema] of Object.entries(schemas)) {
			const resolved = resolveSchema(document, schema);

			expect({
				name,
				properties: Object.keys(resolved.properties ?? {}).length > 0,
			}).toEqual({ name, properties: true });
		}
	});

	it('documents the stable error shape with codes on every error response', () => {
		const schemas = document.components?.schemas ?? {};
		const errorSchema = schemas.ErrorResponseDto
			? resolveSchema(document, schemas.ErrorResponseDto)
			: undefined;
		const codeSchema = errorSchema?.properties?.code as
			SchemaObject | undefined;

		expect(errorSchema?.properties).toHaveProperty('statusCode');
		expect(errorSchema?.properties).toHaveProperty('message');
		expect(errorSchema?.properties).toHaveProperty('error');
		expect(errorSchema?.properties).toHaveProperty('code');
		expect(codeSchema?.enum).toEqual(
			expect.arrayContaining([
				'VALIDATION_ERROR',
				'UNAUTHORIZED',
				'FORBIDDEN',
				'NOT_FOUND',
				'CONFLICT',
				'RATE_LIMITED',
				'INTERNAL_ERROR',
				'HTTP_ERROR',
			]),
		);

		let errorResponses = 0;

		for (const { key, operation } of collectOperations(document)) {
			for (const [code, response] of Object.entries(
				operation.responses ?? {},
			)) {
				if (isSuccessResponseCode(code) || !response || '$ref' in response) {
					continue;
				}

				const schema = response.content?.['application/json']?.schema;
				const resolved = schema ? resolveSchema(document, schema) : undefined;

				expect({
					key,
					code,
					hasStableErrorShape:
						resolved?.properties?.statusCode !== undefined &&
						resolved?.properties?.message !== undefined &&
						resolved?.properties?.error !== undefined &&
						resolved?.properties?.code !== undefined,
				}).toEqual({ key, code, hasStableErrorShape: true });
				errorResponses += 1;
			}
		}

		expect(errorResponses).toBeGreaterThan(0);
	});

	it('documents the GitHub link status on the own profile only', () => {
		const publicProfile = successResponseSchema(
			document,
			`GET ${API_PREFIX}/developer/{username}`,
			'200',
		);
		const ownProfile = successResponseSchema(
			document,
			`GET ${API_PREFIX}/developer/me`,
			'200',
		);

		expect(ownProfile.properties).toHaveProperty('githubLinked');
		expect(ownProfile.properties).toHaveProperty('githubUsername');
		expect(publicProfile.properties).not.toHaveProperty('githubLinked');
		expect(publicProfile.properties).not.toHaveProperty('githubUsername');
	});

	it('never exposes GitHub tokens or the immutable GitHub id in the OpenAPI document', () => {
		const serialized = JSON.stringify(document);

		expect(serialized).not.toContain('githubAccessToken');
		expect(serialized).not.toContain('githubRefreshToken');
		expect(serialized).not.toContain('githubId');
	});

	it('documents the GitHub exchange body and the link endpoint errors', () => {
		const exchangeKey = `POST ${API_PREFIX}/auth/github/exchange`;
		const exchangeSchema = requestBodySchema(document, exchangeKey);
		const codeSchema = exchangeSchema.properties?.code as
			SchemaObject | undefined;

		expect(exchangeSchema.required).toContain('code');
		expect(codeSchema).toMatchObject({ type: 'string' });

		const linkOperation = collectOperations(document).find(
			({ key }) => key === `POST ${API_PREFIX}/auth/github/link`,
		)?.operation;

		for (const code of ['200', '401', '503']) {
			expect({
				code,
				documented: linkOperation?.responses?.[code] !== undefined,
			}).toEqual({ code, documented: true });
		}

		const loginOperation = collectOperations(document).find(
			({ key }) => key === `GET ${API_PREFIX}/auth/github/login`,
		)?.operation;
		const callbackOperation = collectOperations(document).find(
			({ key }) => key === `GET ${API_PREFIX}/auth/github/callback`,
		)?.operation;

		expect(loginOperation?.responses).toHaveProperty('302');
		expect(callbackOperation?.responses).toHaveProperty('302');
	});
});

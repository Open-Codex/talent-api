import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject } from '@nestjs/swagger';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

const PRODUCTION_CORS_ORIGINS = [
	'https://opencodex.app',
	'https://cv.opencodex.app',
];

const DEVELOPMENT_CORS_ORIGINS = [
	'http://localhost:3000',
	'http://127.0.0.1:3000',
];

/**
 * Resolves the allowed CORS origins for the current environment. Production
 * keeps only the live domains; local development, test and any unset
 * environment add the local frontend origins.
 */
export function resolveCorsOrigins(
	nodeEnv: string | undefined = process.env.NODE_ENV,
): string[] {
	if (nodeEnv === 'production') {
		return [...PRODUCTION_CORS_ORIGINS];
	}

	return [...PRODUCTION_CORS_ORIGINS, ...DEVELOPMENT_CORS_ORIGINS];
}

/**
 * Builds the OpenAPI document metadata shared by the runtime setup and the
 * OpenAPI contract test.
 */
export function buildSwaggerConfig(): Omit<OpenAPIObject, 'paths'> {
	return new DocumentBuilder()
		.setTitle('OpenCodex Talent API')
		.setDescription('Professional Developer Hub API')
		.setVersion('1.0')
		.addBearerAuth()
		.build();
}

/**
 * Generates the OpenAPI document from the application metadata.
 */
export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
	return SwaggerModule.createDocument(app, buildSwaggerConfig());
}

/**
 * Applies the production bootstrap configuration to an application instance.
 * Shared by `main.ts` and the e2e harness so the tests exercise the same
 * prefix, validation pipe, CORS, helmet and Swagger wiring as production.
 */
export function configureApp(app: NestExpressApplication): void {
	// Production runs behind nginx on the same host. Trust only loopback
	// proxies and require nginx to overwrite X-Forwarded-For with the
	// verified client IP; direct connections cannot spoof the header.
	app.set('trust proxy', 'loopback');

	app.enableCors({
		origin: resolveCorsOrigins(),
		methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
		credentials: true,
	});

	app.use(
		helmet({
			crossOriginResourcePolicy: { policy: 'cross-origin' },
		}),
	);

	/**
	 * Api Prefix
	 */
	app.setGlobalPrefix('api/v1');

	/**
	 * Global Validation Pipe
	 */
	app.useGlobalPipes(
		new ValidationPipe({
			whitelist: true,
			forbidNonWhitelisted: true,
			transform: true,
		}),
	);

	/**
	 * Swagger Setup
	 */
	const document = createOpenApiDocument(app);

	SwaggerModule.setup('api/docs', app, document);
}

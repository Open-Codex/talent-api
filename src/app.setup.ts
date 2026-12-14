import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject } from '@nestjs/swagger';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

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
		origin: ['https://opencodex.app', 'https://cv.opencodex.app'],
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

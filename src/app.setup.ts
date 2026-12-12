import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

/**
 * Applies the production bootstrap configuration to an application instance.
 * Shared by `main.ts` and the e2e harness so the tests exercise the same
 * prefix, validation pipe, CORS, helmet and Swagger wiring as production.
 */
export function configureApp(app: INestApplication): void {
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
	const config = new DocumentBuilder()
		.setTitle('OpenCodex Talent API')
		.setDescription('Professional Developer Hub API')
		.setVersion('1.0')
		.addBearerAuth()
		.build();

	const document = SwaggerModule.createDocument(app, config);

	SwaggerModule.setup('api/docs', app, document);
}

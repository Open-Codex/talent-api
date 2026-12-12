'use strict';

// Consumes the compiled `dist/` output on purpose: the Swagger CLI plugin only
// runs during `nest build`, so this artifact is the document production serves.
require('reflect-metadata');

const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { Test } = require('@nestjs/testing');

const { AppModule } = require('../dist/app.module');
const { configureApp, createOpenApiDocument } = require('../dist/app.setup');
const { PrismaService } = require('../dist/prisma/prisma.service');

const OUTPUT_PATH = join(process.cwd(), 'openapi.json');
const FORBIDDEN_FIELD = 'passwordHash';

async function main() {
	const moduleRef = await Test.createTestingModule({
		imports: [AppModule],
	})
		.overrideProvider(PrismaService)
		.useValue({})
		.compile();

	const app = moduleRef.createNestApplication();
	configureApp(app);
	const document = createOpenApiDocument(app);
	await app.close();

	const serialized = JSON.stringify(document, null, 2);

	if (serialized.includes(FORBIDDEN_FIELD)) {
		throw new Error(
			`Refusing to export the OpenAPI document: it exposes ${FORBIDDEN_FIELD}.`,
		);
	}

	writeFileSync(OUTPUT_PATH, `${serialized}\n`);
	console.log(`OpenAPI document written to ${OUTPUT_PATH}`);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});

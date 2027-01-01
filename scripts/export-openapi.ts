/** Writes openapi.json. Copy it into each client, then run that client's "api:types" script. */
import { writeFileSync } from 'node:fs';
import '../src/app';
import { generateOpenApiDocument } from '../src/config/openapi';

writeFileSync('openapi.json', `${JSON.stringify(generateOpenApiDocument(), null, 2)}\n`);

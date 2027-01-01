import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

const registry = new OpenAPIRegistry();
registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
});

const errorResponse = registerSchema(
  'ErrorResponse',
  z.object({
    success: z.literal(false),
    error: z.object({
      code: z.string(),
      message: z.string(),
      details: z.array(z.object({ path: z.string(), message: z.string() })),
    }),
    requestId: z.string(),
  }),
);

export const idParams = z.object({ id: z.string() });

/** Names a schema in the generated document. */
export function registerSchema<T extends z.ZodType>(name: string, schema: T): T {
  return schema.meta({ id: name });
}

interface RouteDoc {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  summary: string;
  body?: z.ZodType;
  params?: z.ZodObject;
  query?: z.ZodObject;
  /** Adds the header that selects which society and role the caller is acting as. */
  needsMembership?: boolean;
  needsIdempotencyKey?: boolean;
  meta?: z.ZodType;
  bodyType?: string;
  /** For a response that is a file instead of the usual envelope. */
  responseType?: string;
  response: z.ZodType;
  status?: number;
  isPublic?: boolean;
}

export function documentRoute(doc: RouteDoc): void {
  const headers = z.object({
    ...(doc.needsMembership && { 'X-Membership-Id': z.string() }),
    ...(doc.needsIdempotencyKey && { 'Idempotency-Key': z.string() }),
  });
  const envelope = z.object({
    success: z.literal(true),
    data: doc.response,
    ...(doc.meta && { meta: doc.meta }),
  });
  const request = {
    ...(doc.params && { params: doc.params }),
    ...(doc.query && { query: doc.query }),
    ...(Object.keys(headers.shape).length > 0 && { headers }),
    ...(doc.body && {
      body: {
        required: true,
        content: { [doc.bodyType ?? 'application/json']: { schema: doc.body } },
      },
    }),
  };
  registry.registerPath({
    method: doc.method,
    path: doc.path,
    summary: doc.summary,
    tags: [doc.path.split('/')[1] ?? 'other'],
    security: doc.isPublic ? [] : [{ bearerAuth: [] }],
    request,
    responses: {
      [doc.status ?? 200]: {
        description: 'Success',
        content: doc.responseType
          ? { [doc.responseType]: { schema: doc.response } }
          : { 'application/json': { schema: envelope } },
      },
      default: {
        description: 'Error',
        content: { 'application/json': { schema: errorResponse } },
      },
    },
  });
}

export function generateOpenApiDocument() {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'Society API', version: '1.0.0' },
    servers: [{ url: '/api/v1' }],
  });
}

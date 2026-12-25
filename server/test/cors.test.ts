import type { FastifyInstance } from 'fastify';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { truncateAll } from './helpers.js';

describe('CORS', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
  });

  afterEach(async () => {
    await truncateAll(app);
  });

  it('permite PATCH y DELETE en el preflight para la app web y móvil', async () => {
    for (const method of ['PATCH', 'DELETE']) {
      const res = await app.inject({
        method: 'OPTIONS',
        url: '/api/v1/businesses/test',
        headers: {
          origin: 'http://localhost:8081',
          'access-control-request-method': method,
        },
      });
      expect(res.statusCode).toBe(204);
      expect(res.headers['access-control-allow-methods']).toContain(method);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:8081');
    }
  });
});
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import type { FastifyError } from 'fastify';
import Fastify from 'fastify';
import { CURRENCY, ROLE_NAMES } from '@buenprecio/shared';
import { checkDbConnection, db } from './db.js';
import { env } from './env.js';
import { buildSitemapXml, injectSeo, seoViewForUrl } from './seo.js';
import { LOCAL_UPLOADS_ENABLED, UPLOADS_DIR } from './uploads.js';
import { catalogRoutes } from './routes/catalog.js';
import { authRoutes } from './routes/auth.js';
import { producerRoutes } from './routes/producer.js';
import { adminRoutes } from './routes/admin.js';
import { categoryRoutes } from './routes/categories.js';
import { productCategoryRoutes } from './routes/product-categories.js';
import { businessRoutes } from './routes/businesses.js';
import { uploadRoutes } from './routes/uploads.js';
import { costSheetRoutes } from './routes/cost-sheets.js';
import { priceRecordRoutes } from './routes/price-records.js';
import { taxRoutes } from './routes/taxes.js';
import { documentRoutes } from './routes/documents.js';
import { exchangeRateRoutes } from './routes/exchange-rates.js';
import { complianceRoutes } from './routes/compliance.js';
import { cronRoutes } from './routes/cron.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

// En local la plantilla está en web/dist. En Vercel `scripts/copy-vercel-static.mjs`
// la copia a api/_static, porque web/dist lo sirve Vercel como salida estática.
function resolveSpaDir(): string | null {
  const candidates = [
    env.SPA_DIR ? resolve(process.cwd(), env.SPA_DIR) : undefined,
    resolve(MODULE_DIR, '../../web/dist'),
    resolve(MODULE_DIR, '../../api/_static'),
    resolve(process.cwd(), '../web/dist'),
    resolve(process.cwd(), 'api/_static'),
  ].filter((dir): dir is string => Boolean(dir));
  return candidates.find((dir) => existsSync(join(dir, 'index.html'))) ?? null;
}

const SPA_DIR = resolveSpaDir();

// La query puede llevar secretos (por ejemplo, un enlace de restablecimiento
// viejo con ?token=...), así que no la escribimos en los registros.
const loggerOptions = {
  serializers: {
    req(request: { method?: string; url?: string; headers?: { host?: string }; socket?: { remoteAddress?: string } }) {
      return {
        method: request.method,
        url: request.url?.split('?')[0],
        host: request.headers?.host,
        remoteAddress: request.socket?.remoteAddress,
      };
    },
  },
};

export async function buildApp() {
  const app = Fastify({
    logger: env.NODE_ENV === 'test' ? false : loggerOptions,
    bodyLimit: 6 * 1024 * 1024,
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(jwt, { secret: env.JWT_SECRET });
  await app.register(multipart, { limits: { fileSize: 4 * 1024 * 1024, files: 1 } });
  app.addContentTypeParser(
    /^image\/(jpeg|png|webp|gif)$/,
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );
  // El sistema de archivos de Vercel es de solo lectura: solo preparamos la
  // carpeta local cuando de verdad se pueden guardar archivos ahí.
  if (LOCAL_UPLOADS_ENABLED) {
    await mkdir(UPLOADS_DIR, { recursive: true });
    await app.register(fastifyStatic, { root: UPLOADS_DIR, prefix: '/uploads/' });
  }

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status === 413 || error.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ message: 'El archivo es demasiado grande (máximo 4 MB)' });
    }
    request.log.error(error);
    return reply.code(status).send({ message: error.message ?? 'Error inesperado' });
  });

  app.get('/health', async () => {
    await checkDbConnection();
    return { status: 'ok' };
  });

  app.get('/meta', async () => {
    const [{ now }] = await db.execute(sql`select now() as now`);
    return { roles: ROLE_NAMES, currency: CURRENCY, dbTime: now };
  });

  app.get('/sitemap.xml', async (_request, reply) => {
    const xml = await buildSitemapXml();
    return reply
      .header('content-type', 'application/xml; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .send(xml);
  });

  await app.register(authRoutes, { prefix: '/api/v1' });
  await app.register(catalogRoutes, { prefix: '/api/v1' });
  await app.register(producerRoutes, { prefix: '/api/v1' });
  await app.register(adminRoutes, { prefix: '/api/v1' });
  await app.register(categoryRoutes, { prefix: '/api/v1' });
  await app.register(productCategoryRoutes, { prefix: '/api/v1' });
  await app.register(businessRoutes, { prefix: '/api/v1' });
  await app.register(uploadRoutes, { prefix: '/api/v1' });
  await app.register(costSheetRoutes, { prefix: '/api/v1' });
  await app.register(priceRecordRoutes, { prefix: '/api/v1' });
  await app.register(taxRoutes, { prefix: '/api/v1' });
  await app.register(documentRoutes, { prefix: '/api/v1' });
  await app.register(exchangeRateRoutes, { prefix: '/api/v1' });
  await app.register(complianceRoutes, { prefix: '/api/v1' });
  await app.register(cronRoutes, { prefix: '/api/v1' });

  if (env.NODE_ENV === 'production' && SPA_DIR) {
    const indexHtml = readFileSync(join(SPA_DIR, 'index.html'), 'utf8');
    // Solo servimos archivos estáticos si la carpeta tiene los assets del build.
    // En Vercel los sirve la propia plataforma y aquí solo hay el index.html.
    if (existsSync(join(SPA_DIR, 'assets'))) {
      await app.register(fastifyStatic, { root: SPA_DIR, prefix: '/', decorateReply: false });
    }
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/') || request.url.startsWith('/uploads/')) {
        return reply.code(404).send({ message: 'Not found' });
      }
      const view = await seoViewForUrl(request.url);
      reply.code(view.status ?? 200).type('text/html');
      return reply.send(injectSeo(indexHtml, view));
    });
  }

  return app;
}

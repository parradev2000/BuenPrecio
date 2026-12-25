import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, pipeline } from 'node:stream';
import { promisify } from 'node:util';
import { put } from '@vercel/blob';
import type { FastifyInstance } from 'fastify';
import { authenticate } from '../middleware/auth.js';
import { sendError } from '../lib/errors.js';
import { LOCAL_UPLOADS_ENABLED, USE_BLOB, UPLOADS_DIR } from '../uploads.js';

const pump = promisify(pipeline);

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const MAX_BYTES = 4 * 1024 * 1024;

export async function uploadRoutes(app: FastifyInstance) {
  app.post('/uploads', { preHandler: authenticate }, async (request, reply) => {
    if (!request.isMultipart()) {
      const buffer = request.body as Buffer | undefined;
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        return sendError(reply, 400, 'Se requiere un archivo');
      }
      const contentType = String(request.headers['content-type'] ?? '');
      const mime = contentType.split(';')[0].trim();
      const ext = MIME_EXT[mime];
      if (!ext) {
        return sendError(reply, 400, 'Solo se permiten imágenes (JPEG, PNG, WebP o GIF)');
      }
      if (buffer.length > MAX_BYTES) {
        return sendError(reply, 413, 'La imagen supera el tamaño máximo (4 MB)');
      }
      const name = `${randomUUID()}.${ext}`;
      if (USE_BLOB) {
        const blob = await put(`uploads/${name}`, Readable.from(buffer), {
          access: 'public',
          contentType: mime,
          addRandomSuffix: false,
        });
        return reply.code(201).send({ url: String(blob.url), name });
      }
      if (!LOCAL_UPLOADS_ENABLED) {
        return sendError(reply, 503, 'Las fotos necesitan almacenamiento configurado (Vercel Blob)');
      }
      await mkdir(UPLOADS_DIR, { recursive: true });
      const filePath = join(UPLOADS_DIR, name);
      await pump(Readable.from(buffer), createWriteStream(filePath));
      const url = `/uploads/${name}`;
      return reply.code(201).send({ url, name });
    }
    const data = await request.file();
    if (!data) {
      return sendError(reply, 400, 'Se requiere un archivo');
    }
    const ext = MIME_EXT[data.mimetype];
    if (!ext) {
      return sendError(reply, 400, 'Solo se permiten imágenes (JPEG, PNG, WebP o GIF)');
    }
    const name = `${randomUUID()}.${ext}`;
    if (USE_BLOB) {
      const blob = await put(`uploads/${name}`, data.file, {
        access: 'public',
        contentType: data.mimetype,
        addRandomSuffix: false,
      });
      return reply.code(201).send({ url: String(blob.url), name });
    }
    if (!LOCAL_UPLOADS_ENABLED) {
      return sendError(reply, 503, 'Las fotos necesitan almacenamiento configurado (Vercel Blob)');
    }
    await mkdir(UPLOADS_DIR, { recursive: true });
    const filePath = join(UPLOADS_DIR, name);
    await pump(data.file, createWriteStream(filePath));
    const url = `/uploads/${name}`;
    return reply.code(201).send({ url, name });
  });
}
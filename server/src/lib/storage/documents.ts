import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { head, issueSignedToken, presignUrl, del } from '@vercel/blob';
import type { DocumentMimeType } from '@buenprecio/shared';
import { env } from '../../env.js';
import { LOCAL_UPLOADS_ENABLED, UPLOADS_DIR, USE_BLOB } from '../../uploads.js';

export type DocumentStorageKind = 'blob' | 'local';

const MIME_EXT: Record<DocumentMimeType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const UPLOAD_TTL_MS = 15 * 60_000;
const DOWNLOAD_TTL_SECONDS = 300;

export function documentStorageKind(): DocumentStorageKind {
  if (USE_BLOB) return 'blob';
  if (LOCAL_UPLOADS_ENABLED) return 'local';
  throw new Error('El almacenamiento de documentos no está configurado en este entorno');
}

export function fileNameFromKey(fileKey: string): string {
  return fileKey.split('/').pop() ?? fileKey;
}

export function buildDocumentFileKey(businessId: string, mimeType: DocumentMimeType): string {
  return `${businessId}/documentos/${randomUUID()}.${MIME_EXT[mimeType]}`;
}

export function isValidDocumentKey(businessId: string, fileKey: string): boolean {
  return (
    fileKey.startsWith(`${businessId}/documentos/`) &&
    /^[a-zA-Z0-9/_.-]+$/.test(fileKey) &&
    !fileKey.includes('..') &&
    fileKey.length <= 400
  );
}

function localDocumentsRoot(): string {
  return resolve(UPLOADS_DIR, 'documents');
}

function localPathFor(fileKey: string): string {
  const root = localDocumentsRoot();
  const target = resolve(root, ...fileKey.split('/'));
  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error('Clave de archivo inválida');
  }
  return target;
}

export type UploadTarget = {
  storage: DocumentStorageKind;
  fileKey: string;
  /** URL a la que el navegador sube el archivo (absoluta para Blob; relativa a /api/v1 para local). */
  uploadUrl: string;
  method: 'PUT' | 'POST';
  headers: Record<string, string>;
  expiresAt: string;
};

export async function createUploadTarget(
  businessId: string,
  file: { fileName: string; fileSize: number; mimeType: DocumentMimeType },
): Promise<UploadTarget> {
  const fileKey = buildDocumentFileKey(businessId, file.mimeType);
  const kind = documentStorageKind();
  const validUntil = Date.now() + UPLOAD_TTL_MS;
  const expiresAt = new Date(validUntil).toISOString();

  if (kind === 'blob') {
    const constraints = {
      pathname: fileKey,
      allowedContentTypes: [file.mimeType],
      maximumSizeInBytes: file.fileSize,
    };
    const token = await issueSignedToken({
      ...constraints,
      operations: ['put'],
      validUntil,
    });
    const { presignedUrl } = await presignUrl(token, {
      operation: 'put',
      access: 'private',
      validUntil,
      ...constraints,
    });
    return {
      storage: 'blob',
      fileKey,
      uploadUrl: presignedUrl,
      method: 'PUT',
      headers: { 'content-type': file.mimeType },
      expiresAt,
    };
  }

  return {
    storage: 'local',
    fileKey,
    uploadUrl: `/businesses/${businessId}/documents/local-upload?fileKey=${encodeURIComponent(fileKey)}`,
    method: 'POST',
    headers: {},
    expiresAt,
  };
}

/** Guarda el archivo en el almacenamiento local de desarrollo. */
export async function saveLocalDocument(fileKey: string, data: Buffer): Promise<void> {
  const target = localPathFor(fileKey);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
}

export async function documentObjectExists(businessId: string, fileKey: string): Promise<boolean> {
  if (!isValidDocumentKey(businessId, fileKey)) return false;
  if (documentStorageKind() === 'blob') {
    try {
      const info = await head(fileKey);
      return Boolean(info);
    } catch {
      return false;
    }
  }
  return existsSync(localPathFor(fileKey));
}

export async function readLocalDocument(fileKey: string): Promise<Buffer> {
  return readFile(localPathFor(fileKey));
}

export async function deleteDocumentObject(fileKey: string): Promise<void> {
  try {
    if (documentStorageKind() === 'blob') {
      await del(fileKey);
    } else {
      await unlink(localPathFor(fileKey));
    }
  } catch {
    // Si el objeto ya no existe, no impedimos borrar el registro.
  }
}

function signLocalDownload(documentId: string, exp: number): string {
  return createHmac('sha256', env.JWT_SECRET).update(`${documentId}:${exp}`).digest('hex');
}

export type DownloadTarget = { url: string; expiresAt: string };

/** URL de descarga firmada y de corta duración (Blob privado o enlace firmado local). */
export async function createDownloadTarget(doc: {
  id: string;
  fileKey: string;
}): Promise<DownloadTarget> {
  if (documentStorageKind() === 'blob') {
    const validUntil = Date.now() + DOWNLOAD_TTL_SECONDS * 1000;
    const token = await issueSignedToken({
      pathname: doc.fileKey,
      operations: ['get'],
      validUntil,
    });
    const { presignedUrl } = await presignUrl(token, {
      operation: 'get',
      pathname: doc.fileKey,
      access: 'private',
      validUntil,
    });
    return { url: presignedUrl, expiresAt: new Date(validUntil).toISOString() };
  }
  const exp = Math.floor(Date.now() / 1000) + DOWNLOAD_TTL_SECONDS;
  const sig = signLocalDownload(doc.id, exp);
  return {
    url: `/api/v1/documents/${doc.id}/file?exp=${exp}&sig=${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyLocalDownloadSignature(documentId: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = signLocalDownload(documentId, exp);
  const provided = Buffer.from(sig, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  return provided.length === expectedBuffer.length && timingSafeEqual(provided, expectedBuffer);
}

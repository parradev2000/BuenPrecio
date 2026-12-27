import { z } from 'zod';
import {
  DOCUMENT_LINK_ENTITY_TYPES,
  DOCUMENT_MIME_TYPES,
  DOCUMENT_TYPES,
  DOCUMENT_VISIBILITIES,
  DOCUMENTS_MAX_BYTES,
} from './compliance.js';
import { isoDateSchema } from './validation.js';

export const documentCreateSchema = z
  .object({
    docType: z.enum(DOCUMENT_TYPES),
    title: z
      .string()
      .trim()
      .min(1, 'Escribe un título para el documento')
      .max(200, 'El título no puede superar 200 caracteres'),
    docNumber: z.string().trim().max(100, 'El número no puede superar 100 caracteres').nullable().optional(),
    issuingAuthority: z
      .string()
      .trim()
      .max(200, 'La autoridad emisora no puede superar 200 caracteres')
      .nullable()
      .optional(),
    issueDate: isoDateSchema.nullable().optional(),
    expiryDate: isoDateSchema.nullable().optional(),
    fileKey: z.string().trim().min(1, 'Archivo inválido').max(500, 'Clave de archivo inválida'),
    fileName: z.string().trim().min(1, 'Nombre de archivo inválido').max(255, 'Nombre de archivo demasiado largo'),
    fileSize: z
      .number()
      .int('Tamaño inválido')
      .positive('Tamaño inválido')
      .max(DOCUMENTS_MAX_BYTES, 'El archivo supera el tamaño máximo (15 MB)'),
    mimeType: z.enum(DOCUMENT_MIME_TYPES, 'Solo se permiten PDF, JPEG, PNG o WebP'),
    checksum: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{64}$/i, 'Checksum inválido'),
    visibility: z.enum(DOCUMENT_VISIBILITIES).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.issueDate && data.expiryDate && data.expiryDate < data.issueDate) {
      ctx.addIssue({
        code: 'custom',
        message: 'La fecha de vencimiento no puede ser anterior a la fecha de emisión',
        path: ['expiryDate'],
      });
    }
  });

export const documentUpdateSchema = z.object({
  docType: z.enum(DOCUMENT_TYPES).optional(),
  title: z
    .string()
    .trim()
    .min(1, 'Escribe un título para el documento')
    .max(200, 'El título no puede superar 200 caracteres')
    .optional(),
  docNumber: z.string().trim().max(100, 'El número no puede superar 100 caracteres').nullable().optional(),
  issuingAuthority: z
    .string()
    .trim()
    .max(200, 'La autoridad emisora no puede superar 200 caracteres')
    .nullable()
    .optional(),
  issueDate: isoDateSchema.nullable().optional(),
  expiryDate: isoDateSchema.nullable().optional(),
  visibility: z.enum(DOCUMENT_VISIBILITIES).optional(),
});

export const documentLinkSchema = z.object({
  entityType: z.enum(DOCUMENT_LINK_ENTITY_TYPES),
  entityId: z.string().uuid('Entidad inválida'),
});

export const documentUploadRequestSchema = z.object({
  fileName: z.string().trim().min(1, 'Nombre de archivo inválido').max(255, 'Nombre de archivo demasiado largo'),
  fileSize: z
    .number()
    .int('Tamaño inválido')
    .positive('Tamaño inválido')
    .max(DOCUMENTS_MAX_BYTES, 'El archivo supera el tamaño máximo (15 MB)'),
  mimeType: z.enum(DOCUMENT_MIME_TYPES, 'Solo se permiten PDF, JPEG, PNG o WebP'),
});

export type DocumentCreatePayload = z.infer<typeof documentCreateSchema>;
export type DocumentUpdatePayload = z.infer<typeof documentUpdateSchema>;
export type DocumentLinkPayload = z.infer<typeof documentLinkSchema>;
export type DocumentUploadRequestPayload = z.infer<typeof documentUploadRequestSchema>;

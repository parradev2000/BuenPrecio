import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

// `VARIABLE=` en un .env debe contar como "no definida": si no, el validador
// rechaza la cadena vacía y detiene el arranque.
const optionalText = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(1),
  ADMIN_NAME: z.string().optional(),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  UPLOADS_DIR: optionalText,
  BLOB_READ_WRITE_TOKEN: optionalText,
  BLOB_STORE_ID: optionalText,
  SPA_DIR: optionalText,
  SITE_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().url().optional(),
  ),
  GOOGLE_CLIENT_ID: optionalText,
  ELTOQUE_API_TOKEN: optionalText,
  ELTOQUE_API_URL: optionalText,
  EXCHANGE_RATES_TTL_MINUTES: z.coerce.number().int().positive().optional(),
  CRON_SECRET: optionalText,
  SMTP_HOST: optionalText,
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: optionalText,
  SMTP_PASS: optionalText,
  SMTP_FROM: optionalText,
});

export const env = envSchema.parse(process.env);

export type Env = z.infer<typeof envSchema>;
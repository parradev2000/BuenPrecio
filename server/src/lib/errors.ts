import type { FastifyReply } from 'fastify';

export function sendError(reply: FastifyReply, status: number, message: string) {
  return reply.code(status).send({ message });
}

/** Error con código estable para que el frontend distinga reglas de negocio. */
export function sendProblem(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ message, code });
}

/**
 * Detecta violaciones de restricción única (23505) aunque Drizzle envuelva el
 * error de PostgreSQL en un DrizzleQueryError con `cause`.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    if ((current as { code?: string }).code === '23505') return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
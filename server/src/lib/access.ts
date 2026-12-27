import type { FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { db } from '../db.js';
import { businesses, type Business } from '../schema.js';
import { sendError } from './errors.js';

/**
 * Devuelve el negocio si el usuario autenticado es su dueño o administrador.
 * Si no, responde 404/403 y devuelve null.
 */
export async function ownedBusiness(
  request: FastifyRequest,
  reply: FastifyReply,
  businessId: string,
): Promise<Business | null> {
  const user = request.currentUser!;
  const business = await db.query.businesses.findFirst({ where: eq(businesses.id, businessId) });
  if (!business) {
    sendError(reply, 404, 'Negocio no encontrado');
    return null;
  }
  if (user.role !== 'administrador' && business.ownerId !== user.id) {
    sendError(reply, 403, 'No tienes permisos sobre este negocio');
    return null;
  }
  return business;
}

export function isAdmin(request: FastifyRequest): boolean {
  return request.currentUser?.role === 'administrador';
}

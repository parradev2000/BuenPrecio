import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export type AppRole = 'productor' | 'administrador';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session) {
    return <Navigate to="/entrar" replace />;
  }
  return children;
}

export function RequireRole({ role, children }: { role: AppRole | AppRole[]; children: ReactNode }) {
  const { session } = useAuth();
  if (!session) {
    return <Navigate to="/entrar" replace />;
  }
  const allowed = Array.isArray(role) ? role : [role];
  if (!allowed.includes(session.user.role as AppRole)) {
    return <Navigate to="/" replace />;
  }
  return children;
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (session) {
    return <Navigate to="/" replace />;
  }
  return children;
}

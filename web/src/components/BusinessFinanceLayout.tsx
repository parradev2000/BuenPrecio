import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import { Tag } from 'antd';
import {
  getBusinessOverview,
  type BusinessFinanceOutletContext,
  type BusinessOverview,
} from '../api/finance';
import { Loading } from './ui';

const TABS: Array<{ to: string; label: string; end?: boolean }> = [
  { to: 'productos', label: 'Productos' },
  { to: 'cumplimiento', label: 'Cumplimiento' },
  { to: 'costos', label: 'Costos' },
  { to: 'precios', label: 'Precios' },
  { to: 'tributos', label: 'Tributos' },
  { to: 'documentos', label: 'Documentos' },
];

export function BusinessFinanceLayout() {
  const { businessId } = useParams<{ businessId: string }>();
  const [business, setBusiness] = useState<BusinessOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reloadBusiness = useCallback(async () => {
    if (!businessId) return;
    try {
      const res = await getBusinessOverview(businessId);
      setBusiness(res.business);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el negocio');
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    setLoading(true);
    void reloadBusiness();
  }, [reloadBusiness]);

  if (loading) {
    return <Loading />;
  }
  if (error && !business) {
    return (
      <div>
        <Link to="/mis-negocios" className="text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-brand-400">
          ← Volver a mis negocios
        </Link>
        <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>
      </div>
    );
  }
  if (!business || !businessId) {
    return <p className="text-sm text-slate-500">Negocio no encontrado.</p>;
  }

  const context: BusinessFinanceOutletContext = { business, reloadBusiness };

  return (
    <div>
      <Link
        to="/mis-negocios"
        className="text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-brand-400 dark:hover:text-brand-300"
      >
        ← Volver a mis negocios
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          {business.name}
        </h1>
        <Tag color={business.active ? 'green' : 'default'}>{business.active ? 'Activo' : 'Desactivado'}</Tag>
        <Link
          to={`/mis-negocios/${business.id}/productos`}
          className="text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-brand-400"
        >
          Catálogo de productos →
        </Link>
      </div>
      <p className="mt-1 text-sm text-slate-500">
        Costos, formación de precios, tributos y documentos del negocio · Precios en CUP
      </p>

      <nav className="mt-5 flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-700" aria-label="Módulos del negocio">
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={`/mis-negocios/${business.id}/${tab.to}`}
            end={tab.end}
            className={({ isActive }) =>
              `-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium transition ${
                isActive
                  ? 'border-brand-600 text-brand-700 dark:border-brand-400 dark:text-brand-400'
                  : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>

      <div className="mt-5">
        <Outlet context={context} />
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Button, Tag } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import {
  DOCUMENT_TYPE_LABELS,
  TAX_TYPE_LABELS,
  type ComplianceAlertLevel,
  type DocumentType,
  type TaxTypeCode,
} from '@buenprecio/shared';
import {
  getCompliance,
  type BusinessFinanceOutletContext,
  type ComplianceResponse,
} from '../api/finance';
import { Alert, Loading } from '../components/ui';
import { Card, LevelTag, StatCard } from '../components/financeUi';
import { formatCup, formatDateTime } from '../lib/financeFormat';

const AUDIT_LABELS: Record<string, string> = {
  'cost_sheet.created': 'Ficha de costos creada',
  'cost_sheet.updated': 'Ficha de costos actualizada',
  'cost_sheet.activated': 'Ficha de costos activada',
  'cost_sheet.reviewed': 'Revisión semestral registrada',
  'cost_sheet.versioned': 'Nueva versión de ficha',
  'cost_sheet.archived': 'Ficha de costos archivada',
  'cost_sheet.exported': 'Ficha exportada',
  'inspection_package.generated': 'Expediente de inspección generado',
  'price_record.created': 'Registro de precio creado',
  'price_record.updated': 'Registro de precio actualizado',
  'price_record.applied': 'Precio aplicado al catálogo',
  'price_record.deleted': 'Registro de precio eliminado',
  'tax_obligation.created': 'Obligación tributaria creada',
  'tax_obligation.updated': 'Obligación tributaria actualizada',
  'tax_obligation.deleted': 'Obligación tributaria eliminada',
  'document.created': 'Documento registrado',
  'document.updated': 'Documento actualizado',
  'document.deleted': 'Documento eliminado',
  'document.linked': 'Documento vinculado',
  'document.unlinked': 'Vínculo de documento eliminado',
  'exchange_rates.refreshed': 'Tasas de cambio actualizadas (elTOQUE)',
  'exchange_rates.manual': 'Tasa de cambio manual guardada',
};

function auditLabel(action: string): string {
  return AUDIT_LABELS[action] ?? action;
}

const ALERT_LEVEL_TEXT: Record<ComplianceAlertLevel, string> = {
  ok: 'Vigente',
  notice: 'Aviso',
  warning: 'Atención',
  urgent: 'Urgente',
  expired: 'Vencido',
};

export function CompliancePage() {
  const { business } = useOutletContext<BusinessFinanceOutletContext>();
  const businessId = business.id;
  const [data, setData] = useState<ComplianceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCompliance(businessId);
      setData(res);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el cumplimiento');
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <Loading />;
  }
  if (error && !data) {
    return <Alert kind="error">{error}</Alert>;
  }
  if (!data) {
    return null;
  }

  const { summary, alerts, upcoming, recentAudit } = data;
  const moduleLink = (href: string) => `/mis-negocios/${businessId}/${href}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          Resumen de cumplimiento al <strong>{data.today}</strong>. Los vencimientos se calculan al consultar.
        </p>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
          Actualizar
        </Button>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {alerts.length === 0 ? (
        <Alert kind="success">
          Sin vencimientos críticos: fichas, tributos y documentos están al día.
        </Alert>
      ) : (
        <Alert kind="info">
          Hay {alerts.length} alerta{alerts.length === 1 ? '' : 's'} de cumplimiento que requieren atención.
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Fichas activas"
          value={summary.costSheets.active}
          hint={`${summary.costSheets.drafts} borrador${summary.costSheets.drafts === 1 ? '' : 'es'} · ${summary.costSheets.overdue} vencida${summary.costSheets.overdue === 1 ? '' : 's'} · ${summary.costSheets.dueSoon} próxima${summary.costSheets.dueSoon === 1 ? '' : 's'}`}
          tone={summary.costSheets.overdue > 0 ? 'danger' : summary.costSheets.dueSoon > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Precios activos"
          value={summary.priceRecords.active}
          hint={`${summary.priceRecords.regulatedBreaches} sobre el tope regulado · ${summary.priceRecords.stale} con ficha no vigente`}
          tone={
            summary.priceRecords.regulatedBreaches > 0
              ? 'danger'
              : summary.priceRecords.stale > 0
                ? 'warning'
                : 'success'
          }
        />
        <StatCard
          label="Tributos pendientes"
          value={summary.taxes.pending}
          hint={`${summary.taxes.overdue} vencido${summary.taxes.overdue === 1 ? '' : 's'} · ${summary.taxes.dueSoon} próximo${summary.taxes.dueSoon === 1 ? '' : 's'} a vencer`}
          tone={summary.taxes.overdue > 0 ? 'danger' : summary.taxes.dueSoon > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Documentos"
          value={summary.documents.total}
          hint={`${summary.documents.expired} vencido${summary.documents.expired === 1 ? '' : 's'} · ${summary.documents.dueSoon} próximo${summary.documents.dueSoon === 1 ? '' : 's'} a vencer`}
          tone={summary.documents.expired > 0 ? 'danger' : summary.documents.dueSoon > 0 ? 'warning' : 'default'}
        />
      </div>

      {alerts.length > 0 && (
        <Card title="Alertas de cumplimiento" subtitle="Ordenadas por fecha de vencimiento; primero las vencidas.">
          <ul className="divide-y divide-slate-100 dark:divide-slate-700">
            {alerts.map((alert) => (
              <li key={alert.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <LevelTag level={alert.level} label={ALERT_LEVEL_TEXT[alert.level]} />
                    <span className="font-medium text-slate-900 dark:text-slate-100">{alert.title}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">{alert.detail}</p>
                </div>
                <Link to={moduleLink(alert.href)} className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-400">
                  Ir al módulo →
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card
          title="Fichas por revisar"
          subtitle="Revisión semestral de fichas activas"
          actions={
            <Link to={moduleLink('costos')} className="text-sm font-medium text-brand-700 dark:text-brand-400">
              Ver fichas
            </Link>
          }
        >
          {upcoming.sheets.length === 0 ? (
            <p className="text-sm text-slate-500">Ninguna ficha activa requiere revisión en los próximos 30 días.</p>
          ) : (
            <ul className="space-y-2">
              {upcoming.sheets.map((row) => (
                <li key={row.id} className="rounded-lg border border-slate-100 p-3 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      to={`/mis-negocios/${businessId}/costos/${row.id}`}
                      className="font-medium text-slate-900 hover:text-brand-700 dark:text-slate-100 dark:hover:text-brand-400"
                    >
                      {row.name}
                    </Link>
                    <LevelTag level={row.level} days={row.days} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Revisión: {row.nextReviewDate}
                    {row.itemName ? ` · ${row.itemName}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Tributos próximos"
          subtitle="Obligaciones pendientes por vencer"
          actions={
            <Link to={moduleLink('tributos')} className="text-sm font-medium text-brand-700 dark:text-brand-400">
              Ver tributos
            </Link>
          }
        >
          {upcoming.taxes.length === 0 ? (
            <p className="text-sm text-slate-500">No hay tributos pendientes con vencimiento próximo.</p>
          ) : (
            <ul className="space-y-2">
              {upcoming.taxes.map((row) => (
                <li key={row.id} className="rounded-lg border border-slate-100 p-3 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {TAX_TYPE_LABELS[row.taxType as TaxTypeCode] ?? row.taxType}
                    </span>
                    <LevelTag level={row.level} days={row.days} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Período {row.period} · vence {row.dueDate ?? 'sin fecha'} · {formatCup(row.amount)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Documentos por vencer"
          subtitle={`${upcoming.documentsNext30} documento${upcoming.documentsNext30 === 1 ? '' : 's'} vencen en los próximos 30 días`}
          actions={
            <Link to={moduleLink('documentos')} className="text-sm font-medium text-brand-700 dark:text-brand-400">
              Ver documentos
            </Link>
          }
        >
          {upcoming.documents.length === 0 ? (
            <p className="text-sm text-slate-500">No hay documentos vencidos ni próximos a vencer.</p>
          ) : (
            <ul className="space-y-2">
              {upcoming.documents.map((row) => (
                <li key={row.id} className="rounded-lg border border-slate-100 p-3 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{row.title}</span>
                    <LevelTag level={row.level} days={row.days} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    <Tag>{DOCUMENT_TYPE_LABELS[row.docType as DocumentType] ?? row.docType}</Tag>
                    Vence {row.expiryDate ?? 'sin fecha'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Actividad reciente" subtitle="Últimos movimientos registrados en la auditoría del negocio">
        {recentAudit.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no hay actividad registrada.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-700">
            {recentAudit.map((row) => (
              <li key={row.id} className="flex flex-col gap-1 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="text-slate-800 dark:text-slate-200">{auditLabel(row.action)}</span>
                <span className="text-xs text-slate-500">
                  {formatDateTime(row.createdAt)}
                  {row.userName ? ` · ${row.userName}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

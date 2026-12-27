import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { App, Button, Select, Table, Tag, type TableColumnsType } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { COST_SHEET_STATUS_LABELS, type CostSheetStatus } from '@buenprecio/shared';
import {
  activateCostSheet,
  getCostSheetAlerts,
  listCostSheets,
  type BusinessFinanceOutletContext,
  type CostSheetListItem,
} from '../api/finance';
import { Alert, EmptyState, Loading } from '../components/ui';
import { Card, LevelTag } from '../components/financeUi';
import { formatCup } from '../lib/financeFormat';

const STATUS_COLORS: Record<CostSheetStatus, string> = {
  draft: 'default',
  active: 'green',
  archived: 'default',
};

export function CostSheetsPage() {
  const { business } = useOutletContext<BusinessFinanceOutletContext>();
  const businessId = business.id;
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const [items, setItems] = useState<CostSheetListItem[]>([]);
  const [alerts, setAlerts] = useState<{ overdue: CostSheetListItem[]; dueSoon: CostSheetListItem[] } | null>(null);
  const [status, setStatus] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, alertRes] = await Promise.all([
        listCostSheets(businessId, { status: status || undefined }),
        getCostSheetAlerts(businessId),
      ]);
      setItems(list.items);
      setAlerts({ overdue: alertRes.overdue, dueSoon: alertRes.dueSoon });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las fichas');
    } finally {
      setLoading(false);
    }
  }, [businessId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  function activate(sheet: CostSheetListItem) {
    modal.confirm({
      title: `¿Activar "${sheet.name}"?`,
      content:
        'Al activarla quedará vigente para formar precios. Si otra versión de la misma ficha estaba activa, pasará a archivada. Después solo podrás modificarla creando una nueva versión.',
      okText: 'Activar',
      cancelText: 'Cancelar',
      onOk: async () => {
        setBusyId(sheet.id);
        try {
          await activateCostSheet(businessId, sheet.id);
          message.success('Ficha activada');
          await load();
        } catch (e) {
          message.error(e instanceof Error ? e.message : 'No se pudo activar la ficha');
        } finally {
          setBusyId(null);
        }
      },
    });
  }

  const columns: TableColumnsType<CostSheetListItem> = [
    {
      title: 'Ficha',
      dataIndex: 'name',
      key: 'name',
      render: (_value, row) => (
        <div>
          <Link
            to={`/mis-negocios/${businessId}/costos/${row.id}`}
            className="font-medium text-slate-900 hover:text-brand-700 dark:text-slate-100 dark:hover:text-brand-400"
          >
            {row.name}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
            <Tag>v{row.version}</Tag>
            {row.itemName && <span>{row.itemName}</span>}
          </div>
        </div>
      ),
    },
    {
      title: 'Estado',
      dataIndex: 'status',
      key: 'status',
      render: (value: CostSheetStatus) => (
        <Tag color={STATUS_COLORS[value]}>{COST_SHEET_STATUS_LABELS[value]}</Tag>
      ),
    },
    {
      title: 'Costo total',
      dataIndex: 'totalCost',
      key: 'totalCost',
      align: 'right',
      render: (value: string) => formatCup(value),
    },
    {
      title: 'Costo unitario',
      dataIndex: 'unitCost',
      key: 'unitCost',
      align: 'right',
      render: (value: string) => formatCup(value),
    },
    {
      title: 'PVP sugerido',
      dataIndex: 'suggestedPrice',
      key: 'suggestedPrice',
      align: 'right',
      render: (value: string, row) => (
        <div>
          <span className="font-semibold text-brand-700 dark:text-brand-400">{formatCup(value)}</span>
          <div className="text-xs text-slate-500">Margen {row.desiredMarginPct} %</div>
        </div>
      ),
    },
    {
      title: 'Revisión',
      key: 'review',
      render: (_value, row) => {
        if (row.status !== 'active') {
          return <span className="text-xs text-slate-500">—</span>;
        }
        return (
          <div className="flex flex-col gap-1">
            <span className="text-sm">{row.nextReviewDate}</span>
            <span>
              <LevelTag level={row.reviewAlert.level} days={row.reviewAlert.days} />
            </span>
          </div>
        );
      },
    },
    {
      title: 'Acciones',
      key: 'actions',
      render: (_value, row) => (
        <div className="flex flex-wrap gap-2">
          <Button
            size="small"
            onClick={() => navigate(`/mis-negocios/${businessId}/costos/${row.id}`)}
          >
            {row.status === 'draft' ? 'Editar' : 'Ver'}
          </Button>
          {row.status === 'draft' && (
            <Button size="small" type="primary" loading={busyId === row.id} onClick={() => activate(row)}>
              Activar
            </Button>
          )}
        </div>
      ),
    },
  ];

  const alertRows = alerts ? [...alerts.overdue, ...alerts.dueSoon] : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Fichas de costos y gastos</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Costos en CUP con tasa de cambio registrada por ítem. Revisión obligatoria cada 6 meses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
            Actualizar
          </Button>
          <Link to={`/mis-negocios/${businessId}/costos/nueva`}>
            <Button type="primary" icon={<PlusOutlined />}>
              Nueva ficha
            </Button>
          </Link>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {alertRows.length > 0 && (
        <Alert kind="info">
          <div className="space-y-1">
            <strong>Revisiones pendientes:</strong>
            {alertRows.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-2 text-sm">
                <LevelTag level={row.reviewAlert.level} days={row.reviewAlert.days} />
                <Link
                  to={`/mis-negocios/${businessId}/costos/${row.id}`}
                  className="font-medium text-brand-700 hover:underline dark:text-brand-400"
                >
                  {row.name} (v{row.version})
                </Link>
                <span className="text-slate-500">revisión programada {row.nextReviewDate}</span>
              </div>
            ))}
          </div>
        </Alert>
      )}

      <Card
        actions={
          <Select
            value={status}
            className="w-44"
            onChange={(value) => setStatus(value)}
            options={[
              { value: '', label: 'Todos los estados' },
              { value: 'draft', label: 'Borradores' },
              { value: 'active', label: 'Activas' },
              { value: 'archived', label: 'Archivadas' },
            ]}
          />
        }
        title="Listado"
        subtitle={`${items.length} ficha${items.length === 1 ? '' : 's'}`}
      >
        {loading && items.length === 0 ? (
          <Loading />
        ) : items.length === 0 ? (
          <EmptyState
            message={
              status
                ? 'No hay fichas con ese estado.'
                : 'Todavía no has creado fichas de costos para este negocio.'
            }
            action={
              !status ? (
                <Link to={`/mis-negocios/${businessId}/costos/nueva`}>
                  <Button type="primary" size="small">
                    Crear primera ficha
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <Table<CostSheetListItem>
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={items}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            scroll={{ x: 860 }}
          />
        )}
      </Card>
    </div>
  );
}

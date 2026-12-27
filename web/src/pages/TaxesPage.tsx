import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import { App, Button, Input, Popconfirm, Select, Table, Tag, type TableColumnsType } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import {
  calculateTaxAmount,
  COST_SHEET_STATUS_LABELS,
  TAX_OBLIGATION_STATUS_LABELS,
  TAX_TYPE_CODES,
  TAX_TYPE_LABELS,
  TAX_TYPES,
  todayIso,
  tryDec,
  type TaxObligationStatus,
  type TaxTypeCode,
} from '@buenprecio/shared';
import {
  createTaxObligation,
  deleteTaxObligation,
  getTaxAlerts,
  listCostSheets,
  listTaxObligations,
  updateTaxObligation,
  type BusinessFinanceOutletContext,
  type CostSheetListItem,
  type TaxObligation,
  type TaxObligationInput,
} from '../api/finance';
import { Alert, Loading } from '../components/ui';
import { Card, Labeled, LevelTag } from '../components/financeUi';
import { INPUT_CLASS, formatCup } from '../lib/financeFormat';

type TaxForm = {
  taxType: TaxTypeCode;
  period: string;
  dueDate: string;
  baseAmount: string;
  ratePct: string;
  costSheetId: string | null;
  notes: string;
};

function defaultRate(taxType: TaxTypeCode): string {
  return TAX_TYPES.find((row) => row.code === taxType)?.defaultRatePct ?? '0';
}

function emptyTaxForm(): TaxForm {
  return {
    taxType: 'labor_force_5pct',
    period: todayIso().slice(0, 7),
    dueDate: '',
    baseAmount: '',
    ratePct: defaultRate('labor_force_5pct'),
    costSheetId: null,
    notes: '',
  };
}

export function TaxesPage() {
  const { business } = useOutletContext<BusinessFinanceOutletContext>();
  const businessId = business.id;
  const { message } = App.useApp();

  const [items, setItems] = useState<TaxObligation[]>([]);
  const [alerts, setAlerts] = useState<{ today: string; overdue: TaxObligation[]; dueSoon: TaxObligation[] } | null>(
    null,
  );
  const [sheets, setSheets] = useState<CostSheetListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<TaxForm>(emptyTaxForm);
  const [editing, setEditing] = useState<TaxObligation | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, alertRes, sheetList] = await Promise.all([
        listTaxObligations(businessId, {
          status: statusFilter || undefined,
          taxType: typeFilter || undefined,
        }),
        getTaxAlerts(businessId),
        listCostSheets(businessId, { pageSize: 100 }),
      ]);
      setItems(list.items);
      setAlerts({ today: alertRes.today, overdue: alertRes.overdue, dueSoon: alertRes.dueSoon });
      setSheets(sheetList.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los tributos');
    } finally {
      setLoading(false);
    }
  }, [businessId, statusFilter, typeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const preview = useMemo(() => {
    if (form.baseAmount.trim() === '') return { amount: null as string | null, error: null as string | null };
    try {
      return { amount: calculateTaxAmount(form.baseAmount.trim(), form.ratePct.trim() || '0'), error: null };
    } catch (e) {
      return { amount: null, error: e instanceof Error ? e.message : 'Cálculo inválido' };
    }
  }, [form.baseAmount, form.ratePct]);

  function setField<K extends keyof TaxForm>(field: K, value: TaxForm[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFormError(null);
  }

  function changeTaxType(taxType: TaxTypeCode) {
    setForm((prev) => ({
      ...prev,
      taxType,
      ratePct: defaultRate(taxType),
    }));
    setFormError(null);
  }

  function resetForm() {
    setEditing(null);
    setFormError(null);
    setForm(emptyTaxForm());
  }

  function startEdit(row: TaxObligation) {
    setEditing(row);
    setFormError(null);
    setForm({
      taxType: row.taxType,
      period: row.period,
      dueDate: row.dueDate ?? '',
      baseAmount: row.baseAmount,
      ratePct: row.ratePct,
      costSheetId: row.costSheetId,
      notes: row.notes ?? '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (!TAX_TYPE_CODES.includes(form.taxType)) {
      setFormError('Selecciona el tipo de tributo');
      return;
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.period)) {
      setFormError('Indica el período en formato AAAA-MM');
      return;
    }
    const base = tryDec(form.baseAmount);
    if (!base || base.lt(0)) {
      setFormError('La base de cálculo debe ser un número mayor o igual a 0');
      return;
    }
    const rate = tryDec(form.ratePct);
    if (!rate || rate.lt(0) || rate.gt(100)) {
      setFormError('La tasa debe estar entre 0 % y 100 %');
      return;
    }
    const payload: TaxObligationInput = {
      taxType: form.taxType,
      period: form.period,
      dueDate: form.dueDate || null,
      baseAmount: form.baseAmount.trim(),
      ratePct: form.ratePct.trim(),
      costSheetId: form.costSheetId,
      notes: form.notes.trim() || null,
    };
    setBusy('save');
    try {
      if (editing) {
        await updateTaxObligation(businessId, editing.id, payload);
        message.success('Obligación tributaria actualizada');
      } else {
        const res = await createTaxObligation(businessId, payload);
        message.success(`Obligación registrada: ${formatCup(res.taxObligation.amount)}`);
      }
      resetForm();
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo guardar la obligación tributaria');
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(row: TaxObligation, status: TaxObligationStatus) {
    setBusy(`status-${row.id}`);
    try {
      await updateTaxObligation(businessId, row.id, { status });
      message.success(status === 'paid' ? 'Tributo marcado como pagado' : 'Tributo marcado como pendiente');
      if (editing?.id === row.id) setEditing({ ...editing, status });
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'No se pudo actualizar el estado');
    } finally {
      setBusy(null);
    }
  }

  async function remove(row: TaxObligation) {
    setBusy(`delete-${row.id}`);
    try {
      await deleteTaxObligation(businessId, row.id);
      message.success('Obligación tributaria eliminada');
      if (editing?.id === row.id) resetForm();
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'No se pudo eliminar la obligación');
    } finally {
      setBusy(null);
    }
  }

  const columns: TableColumnsType<TaxObligation> = [
    {
      title: 'Tributo',
      key: 'taxType',
      render: (_value, row) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {TAX_TYPE_LABELS[row.taxType] ?? row.taxType}
          </div>
          {row.notes && <div className="mt-0.5 text-xs text-slate-500">{row.notes}</div>}
          {row.costSheetId && (
            <div className="mt-0.5 text-xs text-slate-500">
              Ficha:{' '}
              {sheets.find((sheet) => sheet.id === row.costSheetId)?.name ?? 'ficha de costos'}
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Período',
      dataIndex: 'period',
      key: 'period',
      render: (value: string) => <span className="font-medium">{value}</span>,
    },
    {
      title: 'Base / Tasa',
      key: 'base',
      align: 'right',
      render: (_value, row) => (
        <div className="text-sm">
          <div>{formatCup(row.baseAmount)}</div>
          <div className="text-xs text-slate-500">{row.ratePct} %</div>
        </div>
      ),
    },
    {
      title: 'Importe',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right',
      render: (value: string) => (
        <span className="font-bold text-brand-700 dark:text-brand-400">{formatCup(value)}</span>
      ),
    },
    {
      title: 'Vencimiento',
      key: 'dueDate',
      render: (_value, row) => (
        <div className="flex flex-col gap-1">
          <span className="text-sm">{row.dueDate ?? 'Sin fecha'}</span>
          {row.status === 'pending' && row.dueDate && (
            <span>
              <LevelTag level={row.dueAlert.level} days={row.dueAlert.days} />
            </span>
          )}
        </div>
      ),
    },
    {
      title: 'Estado',
      key: 'status',
      render: (_value, row) => (
        <Tag color={row.status === 'paid' ? 'green' : 'orange'}>
          {TAX_OBLIGATION_STATUS_LABELS[row.status]}
        </Tag>
      ),
    },
    {
      title: 'Acciones',
      key: 'actions',
      render: (_value, row) => (
        <div className="flex flex-wrap gap-2">
          {row.status === 'pending' ? (
            <Button
              size="small"
              type="primary"
              loading={busy === `status-${row.id}`}
              onClick={() => void setStatus(row, 'paid')}
            >
              Marcar pagado
            </Button>
          ) : (
            <Button size="small" loading={busy === `status-${row.id}`} onClick={() => void setStatus(row, 'pending')}>
              Marcar pendiente
            </Button>
          )}
          <Button size="small" onClick={() => startEdit(row)}>
            Editar
          </Button>
          <Popconfirm
            title="¿Eliminar esta obligación tributaria?"
            okText="Eliminar"
            cancelText="Cancelar"
            okButtonProps={{ danger: true }}
            onConfirm={() => remove(row)}
          >
            <Button size="small" danger loading={busy === `delete-${row.id}`}>
              Eliminar
            </Button>
          </Popconfirm>
        </div>
      ),
    },
  ];

  const alertRows = alerts ? [...alerts.overdue, ...alerts.dueSoon] : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Tributos y obligaciones</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Seguridad Social, impuesto por la utilización de la fuerza de trabajo (5 %), impuesto sobre ventas y otros
            tributos. Importe = base × tasa.
          </p>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
          Actualizar
        </Button>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {alertRows.length > 0 && (
        <Alert kind="info">
          <div className="space-y-1">
            <strong>Vencimientos pendientes:</strong>
            {alertRows.map((row) => (
              <div key={row.id} className="flex flex-wrap items-center gap-2 text-sm">
                <LevelTag level={row.dueAlert.level} days={row.dueAlert.days} />
                <span className="font-medium">
                  {TAX_TYPE_LABELS[row.taxType] ?? row.taxType} · {row.period}
                </span>
                <span className="text-slate-500">
                  vence {row.dueDate ?? 'sin fecha'} · {formatCup(row.amount)}
                </span>
              </div>
            ))}
          </div>
        </Alert>
      )}

      <Card
        title={editing ? `Editar obligación: ${TAX_TYPE_LABELS[editing.taxType]} ${editing.period}` : 'Registrar obligación tributaria'}
        actions={
          editing ? (
            <Button size="small" onClick={resetForm}>
              Cancelar edición
            </Button>
          ) : undefined
        }
      >
        {formError && <Alert kind="error">{formError}</Alert>}
        <form onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Labeled label="Tipo de tributo *">
              <Select
                className="w-full"
                value={form.taxType}
                onChange={(value) => changeTaxType(value as TaxTypeCode)}
                options={TAX_TYPES.map((row) => ({ value: row.code, label: row.label }))}
              />
            </Labeled>
            <Labeled label="Período (AAAA-MM) *">
              <input
                type="month"
                className={INPUT_CLASS}
                value={form.period}
                onChange={(e) => setField('period', e.target.value)}
              />
            </Labeled>
            <Labeled label="Fecha de vencimiento">
              <input
                type="date"
                className={INPUT_CLASS}
                value={form.dueDate}
                onChange={(e) => setField('dueDate', e.target.value)}
              />
            </Labeled>
            <Labeled label="Base de cálculo (CUP) *">
              <input
                className={INPUT_CLASS}
                inputMode="decimal"
                placeholder="Ej. 10000"
                value={form.baseAmount}
                onChange={(e) => setField('baseAmount', e.target.value)}
              />
            </Labeled>
            <Labeled label="Tasa (%) *">
              <input
                className={INPUT_CLASS}
                inputMode="decimal"
                value={form.ratePct}
                onChange={(e) => setField('ratePct', e.target.value)}
              />
            </Labeled>
            <Labeled label="Ficha de costos relacionada (opcional)">
              <Select
                className="w-full"
                allowClear
                value={form.costSheetId ?? undefined}
                placeholder="Sin vínculo"
                onChange={(value) => setField('costSheetId', (value as string | undefined) ?? null)}
                options={sheets.map((sheet) => ({
                  value: sheet.id,
                  label: `${sheet.name} v${sheet.version} · ${COST_SHEET_STATUS_LABELS[sheet.status]}`,
                }))}
              />
            </Labeled>
            <Labeled label="Notas" className="sm:col-span-2">
              <Input
                value={form.notes}
                maxLength={500}
                placeholder="Ej. Nómina de diciembre, ventas del mes…"
                onChange={(e) => setField('notes', e.target.value)}
              />
            </Labeled>
            <div className="flex flex-col justify-end">
              <div className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-900/40">
                <span className="text-slate-500">Importe calculado: </span>
                {preview.error ? (
                  <span className="text-red-600 dark:text-red-400">{preview.error}</span>
                ) : (
                  <span className="text-lg font-bold text-brand-700 dark:text-brand-400">
                    {preview.amount ? formatCup(preview.amount) : '—'}
                  </span>
                )}
              </div>
              <Button type="primary" htmlType="submit" loading={busy === 'save'}>
                {editing ? 'Guardar cambios' : 'Registrar obligación'}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      <Card
        title="Obligaciones registradas"
        subtitle={`${items.length} obligaci${items.length === 1 ? 'ón' : 'ones'}`}
        actions={
          <>
            <Select
              className="w-40"
              value={typeFilter}
              onChange={(value) => setTypeFilter(value)}
              options={[
                { value: '', label: 'Todos los tributos' },
                ...TAX_TYPE_CODES.map((code) => ({ value: code, label: TAX_TYPE_LABELS[code] })),
              ]}
            />
            <Select
              className="w-40"
              value={statusFilter}
              onChange={(value) => setStatusFilter(value)}
              options={[
                { value: '', label: 'Todos los estados' },
                { value: 'pending', label: 'Pendientes' },
                { value: 'paid', label: 'Pagados' },
              ]}
            />
          </>
        }
      >
        {loading && items.length === 0 ? (
          <Loading />
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-500">
            {statusFilter || typeFilter
              ? 'No hay obligaciones con los filtros seleccionados.'
              : 'Todavía no has registrado obligaciones tributarias.'}
          </p>
        ) : (
          <Table<TaxObligation>
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={items}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            scroll={{ x: 980 }}
          />
        )}
      </Card>
    </div>
  );
}

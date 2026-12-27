import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { App, Button, Input, Popconfirm, Select, Table, Tag, type TableColumnsType } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import {
  calculateFinalPrice,
  COST_SHEET_STATUS_LABELS,
  DEFAULT_NORMATIVE_BASIS,
  DEFAULT_ROUNDING_RULE,
  PRICE_MARGIN_TYPE_LABELS,
  PRICE_MARGIN_TYPES,
  PRICE_RECORD_STATUS_LABELS,
  realMarginPct,
  REGULATED_MAX_MARGIN_PCT,
  ROUNDING_RULE_LABELS,
  ROUNDING_RULES,
  todayIso,
  tryDec,
  type PriceCalculation,
  type PriceMarginType,
  type PriceRecordStatus,
  type RoundingRule,
} from '@buenprecio/shared';
import {
  applyPriceRecord,
  createPriceRecord,
  deletePriceRecord,
  getPriceRecordAlerts,
  listCostSheets,
  listPriceRecords,
  updatePriceRecord,
  type BusinessFinanceOutletContext,
  type CostSheetListItem,
  type PriceRecord,
  type PriceRecordInput,
} from '../api/finance';
import { Alert, Loading } from '../components/ui';
import { Card, Labeled } from '../components/financeUi';
import { INPUT_CLASS, formatCup, formatDateTime } from '../lib/financeFormat';

type PriceForm = {
  itemId: string | null;
  costSheetId: string;
  marginPct: string;
  marginType: PriceMarginType;
  taxesPct: string;
  roundingRule: RoundingRule;
  normativeBasis: string;
  effectiveFrom: string;
  effectiveTo: string;
  justification: string;
};

function emptyPriceForm(): PriceForm {
  return {
    itemId: null,
    costSheetId: '',
    marginPct: '20',
    marginType: 'commercial',
    taxesPct: '0',
    roundingRule: DEFAULT_ROUNDING_RULE,
    normativeBasis: DEFAULT_NORMATIVE_BASIS,
    effectiveFrom: todayIso(),
    effectiveTo: '',
    justification: '',
  };
}

const RECORD_STATUS_COLORS: Record<PriceRecordStatus, string> = {
  draft: 'default',
  active: 'green',
  superseded: 'default',
};

export function PricingPage() {
  const { business, reloadBusiness } = useOutletContext<BusinessFinanceOutletContext>();
  const businessId = business.id;
  const { message, modal } = App.useApp();
  const items = business.items ?? [];

  const [records, setRecords] = useState<PriceRecord[]>([]);
  const [alerts, setAlerts] = useState<{ regulatedBreaches: PriceRecord[]; staleRecords: PriceRecord[] } | null>(null);
  const [activeSheets, setActiveSheets] = useState<CostSheetListItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [form, setForm] = useState<PriceForm>(emptyPriceForm);
  const [editing, setEditing] = useState<PriceRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, alertRes, sheets] = await Promise.all([
        listPriceRecords(businessId, { status: statusFilter || undefined }),
        getPriceRecordAlerts(businessId),
        listCostSheets(businessId, { status: 'active', pageSize: 100 }),
      ]);
      setRecords(list.items);
      setAlerts({ regulatedBreaches: alertRes.regulatedBreaches, staleRecords: alertRes.staleRecords });
      setActiveSheets(sheets.items);
      setForm((prev) =>
        prev.costSheetId || sheets.items.length === 0
          ? prev
          : { ...prev, costSheetId: sheets.items[0].id },
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los registros de precio');
    } finally {
      setLoading(false);
    }
  }, [businessId, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedItem = items.find((item) => item.id === form.itemId) ?? null;
  const selectedSheet = activeSheets.find((sheet) => sheet.id === form.costSheetId) ?? null;
  const regulated = selectedItem?.regulated === true || form.marginType === 'regulated';

  const preview = useMemo<{ calc: PriceCalculation | null; error: string | null }>(() => {
    if (!selectedSheet) return { calc: null, error: null };
    if (tryDec(form.marginPct) === null) return { calc: null, error: 'Escribe un margen numérico' };
    const taxes = form.taxesPct.trim() === '' ? '0' : form.taxesPct.trim();
    if (tryDec(taxes) === null) return { calc: null, error: 'Escribe los impuestos como porcentaje numérico' };
    try {
      return {
        calc: calculateFinalPrice({
          unitCost: selectedSheet.unitCost,
          marginPct: form.marginPct.trim(),
          marginType: form.marginType,
          taxesPct: taxes,
          roundingRule: form.roundingRule,
          regulated,
        }),
        error: null,
      };
    } catch (e) {
      return { calc: null, error: e instanceof Error ? e.message : 'No se pudo calcular el precio' };
    }
  }, [selectedSheet, form.marginPct, form.taxesPct, form.marginType, form.roundingRule, regulated]);

  function setField<K extends keyof PriceForm>(field: K, value: PriceForm[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setFormError(null);
  }

  function changeItem(itemId: string | null) {
    const item = items.find((row) => row.id === itemId) ?? null;
    setForm((prev) => ({
      ...prev,
      itemId,
      marginType: item?.regulated
        ? 'regulated'
        : item
          ? prev.marginType === 'regulated'
            ? 'commercial'
            : prev.marginType
          : prev.marginType,
    }));
    setFormError(null);
  }

  function resetForm() {
    setEditing(null);
    setFormError(null);
    setForm({
      ...emptyPriceForm(),
      costSheetId: activeSheets[0]?.id ?? '',
    });
  }

  function startEdit(record: PriceRecord) {
    setEditing(record);
    setFormError(null);
    setForm({
      itemId: record.itemId,
      costSheetId: record.sheetStatus === 'active' ? record.costSheetId : activeSheets[0]?.id ?? record.costSheetId,
      marginPct: record.marginPct,
      marginType: record.marginType,
      taxesPct: record.taxesPct,
      roundingRule: record.roundingRule,
      normativeBasis: record.normativeBasis,
      effectiveFrom: record.effectiveFrom,
      effectiveTo: record.effectiveTo ?? '',
      justification: record.justification ?? '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (!selectedSheet) {
      setFormError('Selecciona una ficha de costos activa');
      return;
    }
    const margin = tryDec(form.marginPct);
    if (!margin || margin.lt(0)) {
      setFormError('El margen debe ser un número mayor o igual a 0');
      return;
    }
    const taxes = form.taxesPct.trim() === '' ? '0' : form.taxesPct.trim();
    const parsedTaxes = tryDec(taxes);
    if (!parsedTaxes || parsedTaxes.lt(0) || parsedTaxes.gt(100)) {
      setFormError('Los impuestos deben estar entre 0 % y 100 %');
      return;
    }
    if (!form.normativeBasis.trim()) {
      setFormError('Indica la base normativa del precio');
      return;
    }
    if (form.effectiveTo && form.effectiveFrom && form.effectiveTo < form.effectiveFrom) {
      setFormError('La fecha de fin no puede ser anterior a la fecha de inicio');
      return;
    }
    if (preview.error) {
      setFormError(preview.error);
      return;
    }
    if (preview.calc?.exceedsCap) {
      setFormError(
        `El margen declarado o el margen real del PVP redondeado supera el tope del ${REGULATED_MAX_MARGIN_PCT} % para productos regulados`,
      );
      return;
    }
    const payload: PriceRecordInput = {
      itemId: form.itemId,
      costSheetId: form.costSheetId,
      marginPct: form.marginPct.trim(),
      marginType: form.marginType,
      taxesPct: taxes,
      roundingRule: form.roundingRule,
      normativeBasis: form.normativeBasis.trim(),
      effectiveFrom: form.effectiveFrom || undefined,
      effectiveTo: form.effectiveTo || null,
      justification: form.justification.trim() || null,
    };
    setBusy('save');
    try {
      if (editing) {
        await updatePriceRecord(businessId, editing.id, payload);
        message.success('Registro de precio actualizado');
      } else {
        const res = await createPriceRecord(businessId, payload);
        message.success(`Registro creado: PVP ${formatCup(res.priceRecord.finalPrice)}`);
      }
      resetForm();
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo guardar el registro de precio');
    } finally {
      setBusy(null);
    }
  }

  function confirmApply(record: PriceRecord) {
    const newMargin = realMarginPct({
      unitCost: record.baseCost,
      catalogPrice: record.finalPrice,
      taxesPct: record.taxesPct,
    });
    modal.confirm({
      title: 'Aplicar precio al catálogo',
      content: (
        <div className="space-y-1 text-sm">
          <p>
            Se actualizará el precio público de <strong>{record.itemName ?? 'el producto'}</strong> de{' '}
            {formatCup(record.itemPrice)} a <strong>{formatCup(record.finalPrice)}</strong>.
          </p>
          <p>
            Costo base {formatCup(record.baseCost)} · margen real del nuevo PVP {newMargin} %
            {record.itemRegulated ? ` · producto regulado (tope ${REGULATED_MAX_MARGIN_PCT} %)` : ''}.
          </p>
        </div>
      ),
      okText: 'Aplicar al catálogo',
      cancelText: 'Cancelar',
      onOk: async () => {
        setBusy(`apply-${record.id}`);
        try {
          const res = await applyPriceRecord(businessId, record.id);
          message.success(`Precio del catálogo actualizado a ${formatCup(res.item.price)}`);
          await Promise.all([load(), reloadBusiness()]);
        } catch (e) {
          message.error(e instanceof Error ? e.message : 'No se pudo aplicar el precio');
        } finally {
          setBusy(null);
        }
      },
    });
  }

  async function remove(record: PriceRecord) {
    setBusy(`delete-${record.id}`);
    try {
      await deletePriceRecord(businessId, record.id);
      message.success('Registro de precio eliminado');
      if (editing?.id === record.id) resetForm();
      await load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'No se pudo eliminar el registro');
    } finally {
      setBusy(null);
    }
  }

  const columns: TableColumnsType<PriceRecord> = [
    {
      title: 'Producto y base normativa',
      key: 'item',
      render: (_value, row) => (
        <div>
          <div className="flex flex-wrap items-center gap-1 font-medium text-slate-900 dark:text-slate-100">
            {row.itemName ?? 'Sin producto'}
            {row.itemRegulated && <Tag color="red">Regulado</Tag>}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">{row.normativeBasis}</div>
        </div>
      ),
    },
    {
      title: 'Ficha de costos',
      key: 'sheet',
      render: (_value, row) => (
        <div className="text-sm">
          <Link
            to={`/mis-negocios/${businessId}/costos/${row.costSheetId}`}
            className="font-medium text-brand-700 hover:underline dark:text-brand-400"
          >
            {row.sheetName ?? 'Ficha'} {row.sheetVersion ? `v${row.sheetVersion}` : ''}
          </Link>
          <div className="mt-0.5 text-xs text-slate-500">
            Costo base {formatCup(row.baseCost)}
            {row.sheetStatus && row.sheetStatus !== 'active' && (
              <Tag color="orange" className="ml-1">
                {COST_SHEET_STATUS_LABELS[row.sheetStatus]}
              </Tag>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Margen',
      key: 'margin',
      render: (_value, row) => (
        <div className="text-sm">
          <span className="font-semibold">{row.marginPct} %</span>
          {Number(row.taxesPct) > 0 && <span className="text-slate-500"> + {row.taxesPct} % imp.</span>}
          <div className="mt-0.5 text-xs text-slate-500">{PRICE_MARGIN_TYPE_LABELS[row.marginType]}</div>
        </div>
      ),
    },
    {
      title: 'PVP final',
      key: 'finalPrice',
      align: 'right',
      render: (_value, row) => (
        <div>
          <span className="font-bold text-brand-700 dark:text-brand-400">{formatCup(row.finalPrice)}</span>
          <div className="mt-0.5 text-xs text-slate-500">
            {row.effectiveFrom}
            {row.effectiveTo ? ` → ${row.effectiveTo}` : ''}
          </div>
        </div>
      ),
    },
    {
      title: 'Catálogo actual',
      key: 'catalog',
      render: (_value, row) => (
        <div className="text-sm">
          <span className="font-medium">{row.itemPrice !== null ? formatCup(row.itemPrice) : '—'}</span>
          {row.itemRegulated ? (
            <div className="mt-1">
              {row.exceedsCap ? (
                <Tag color="red">Excede tope {REGULATED_MAX_MARGIN_PCT} %</Tag>
              ) : (
                <Tag color="green">Dentro del tope</Tag>
              )}
              <div className="mt-0.5 text-xs text-slate-500">Margen real {row.catalogMarginPct ?? '—'} %</div>
            </div>
          ) : (
            row.catalogMarginPct !== null && (
              <div className="mt-0.5 text-xs text-slate-500">Margen real {row.catalogMarginPct} %</div>
            )
          )}
        </div>
      ),
    },
    {
      title: 'Estado',
      key: 'status',
      render: (_value, row) => (
        <div className="flex flex-col gap-1">
          <span>
            <Tag color={RECORD_STATUS_COLORS[row.status]}>{PRICE_RECORD_STATUS_LABELS[row.status]}</Tag>
          </span>
          {row.appliedAt && (
            <span className="text-xs text-slate-500">
              Aplicado {formatDateTime(row.appliedAt)}
              {row.previousCatalogPrice ? ` · antes ${formatCup(row.previousCatalogPrice)}` : ''}
            </span>
          )}
        </div>
      ),
    },
    {
      title: 'Acciones',
      key: 'actions',
      render: (_value, row) => {
        const editable = !row.appliedAt && row.status !== 'superseded';
        return (
          <div className="flex flex-wrap gap-2">
            {row.status === 'active' && row.itemId && !row.appliedAt && (
              <Button
                size="small"
                type="primary"
                loading={busy === `apply-${row.id}`}
                onClick={() => confirmApply(row)}
              >
                Aplicar al catálogo
              </Button>
            )}
            {editable && (
              <Button size="small" onClick={() => startEdit(row)}>
                Editar
              </Button>
            )}
            {!row.appliedAt && (
              <Popconfirm
                title="¿Eliminar este registro de precio?"
                okText="Eliminar"
                cancelText="Cancelar"
                okButtonProps={{ danger: true }}
                onConfirm={() => remove(row)}
              >
                <Button size="small" danger loading={busy === `delete-${row.id}`}>
                  Eliminar
                </Button>
              </Popconfirm>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Formación de precios (PVP)</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            PVP = costo unitario × (1 + margen) × (1 + impuestos), redondeado. Productos regulados: tope de margen del{' '}
            {REGULATED_MAX_MARGIN_PCT} % evaluado sobre el margen declarado y sobre el PVP redondeado.
          </p>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
          Actualizar
        </Button>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {alerts && alerts.regulatedBreaches.length > 0 && (
        <Alert kind="error">
          <strong>Productos regulados por encima del tope del {REGULATED_MAX_MARGIN_PCT} %:</strong>{' '}
          {alerts.regulatedBreaches
            .map((row) => `${row.itemName ?? 'Producto'} (margen real ${row.catalogMarginPct} %)`)
            .join('; ')}
          . Ajusta el precio del catálogo o crea un nuevo registro de precio.
        </Alert>
      )}
      {alerts && alerts.staleRecords.length > 0 && (
        <Alert kind="info">
          Hay {alerts.staleRecords.length} registro{alerts.staleRecords.length === 1 ? '' : 's'} de precio activo
          {alerts.staleRecords.length === 1 ? '' : 's'} cuya ficha de costos ya no está vigente. Crea una nueva
          versión de la ficha y actualiza el precio.
        </Alert>
      )}

      <Card
        title={editing ? `Editar registro de precio${editing.itemName ? `: ${editing.itemName}` : ''}` : 'Nuevo registro de precio'}
        subtitle="El servidor recalcula siempre el PVP; la vista previa usa el mismo motor de cálculo."
        actions={
          editing ? (
            <Button size="small" onClick={resetForm}>
              Cancelar edición
            </Button>
          ) : undefined
        }
      >
        {activeSheets.length === 0 && (
          <Alert kind="info">
            No hay fichas de costos activas. Activa una ficha para poder formar precios.{' '}
            <Link to={`/mis-negocios/${businessId}/costos`} className="font-medium underline">
              Ir a fichas de costos
            </Link>
          </Alert>
        )}
        {formError && <Alert kind="error">{formError}</Alert>}
        <form onSubmit={submit}>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-3 lg:col-span-2">
              <div className="grid gap-3 sm:grid-cols-2">
                <Labeled label="Ficha de costos activa *">
                  <Select
                    className="w-full"
                    value={form.costSheetId || undefined}
                    placeholder="Selecciona una ficha activa"
                    onChange={(value) => setField('costSheetId', (value as string | undefined) ?? '')}
                    options={activeSheets.map((sheet) => ({
                      value: sheet.id,
                      label: `${sheet.name} v${sheet.version} · costo unitario ${formatCup(sheet.unitCost)}`,
                    }))}
                  />
                </Labeled>
                <Labeled label="Producto del catálogo">
                  <Select
                    className="w-full"
                    allowClear
                    value={form.itemId ?? undefined}
                    placeholder="Sin producto (solo cálculo)"
                    onChange={(value) => changeItem((value as string | undefined) ?? null)}
                    options={items.map((item) => ({
                      value: item.id,
                      label: `${item.name}${item.regulated ? ' · REGULADO' : ''} · catálogo ${formatCup(item.price)}`,
                    }))}
                  />
                </Labeled>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Labeled label="Margen (%) *">
                  <input
                    className={INPUT_CLASS}
                    inputMode="decimal"
                    value={form.marginPct}
                    onChange={(e) => setField('marginPct', e.target.value)}
                  />
                </Labeled>
                <Labeled label="Tipo de margen">
                  <Select
                    className="w-full"
                    value={form.marginType}
                    onChange={(value) => setField('marginType', value as PriceMarginType)}
                    options={PRICE_MARGIN_TYPES.map((type) => ({
                      value: type,
                      label: PRICE_MARGIN_TYPE_LABELS[type],
                    }))}
                  />
                </Labeled>
                <Labeled label="Impuestos sobre ventas (%)">
                  <input
                    className={INPUT_CLASS}
                    inputMode="decimal"
                    value={form.taxesPct}
                    onChange={(e) => setField('taxesPct', e.target.value)}
                  />
                </Labeled>
                <Labeled label="Redondeo">
                  <Select
                    className="w-full"
                    value={form.roundingRule}
                    onChange={(value) => setField('roundingRule', value as RoundingRule)}
                    options={ROUNDING_RULES.map((rule) => ({
                      value: rule,
                      label: ROUNDING_RULE_LABELS[rule],
                    }))}
                  />
                </Labeled>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Labeled label="Base normativa *">
                  <Input
                    value={form.normativeBasis}
                    maxLength={300}
                    onChange={(e) => setField('normativeBasis', e.target.value)}
                  />
                </Labeled>
                <div className="grid grid-cols-2 gap-3">
                  <Labeled label="Vigente desde">
                    <input
                      type="date"
                      className={INPUT_CLASS}
                      value={form.effectiveFrom}
                      onChange={(e) => setField('effectiveFrom', e.target.value)}
                    />
                  </Labeled>
                  <Labeled label="Vigente hasta (opcional)">
                    <input
                      type="date"
                      className={INPUT_CLASS}
                      value={form.effectiveTo}
                      onChange={(e) => setField('effectiveTo', e.target.value)}
                    />
                  </Labeled>
                </div>
              </div>
              <Labeled label="Justificación (opcional)">
                <Input.TextArea
                  rows={2}
                  value={form.justification}
                  maxLength={1000}
                  placeholder="Ej. Alza del precio de la harina en el mercado informal."
                  onChange={(e) => setField('justification', e.target.value)}
                />
              </Labeled>
              {selectedItem?.regulated && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {selectedItem.name} está marcado como producto regulado: el margen declarado y el margen real del PVP
                  redondeado no pueden superar el {REGULATED_MAX_MARGIN_PCT} %.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="primary"
                  htmlType="submit"
                  loading={busy === 'save'}
                  disabled={activeSheets.length === 0 || preview.calc?.exceedsCap === true}
                >
                  {editing ? 'Guardar cambios' : 'Crear registro de precio'}
                </Button>
                {editing && (
                  <Button onClick={resetForm}>Cancelar</Button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/40">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Vista previa del cálculo</h3>
              {!selectedSheet ? (
                <p className="mt-2 text-sm text-slate-500">Selecciona una ficha activa para calcular el PVP.</p>
              ) : preview.error ? (
                <p className="mt-2 text-sm text-red-600 dark:text-red-400">{preview.error}</p>
              ) : preview.calc ? (
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Costo unitario (ficha)</dt>
                    <dd className="font-medium">{formatCup(preview.calc.baseCost)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Margen declarado</dt>
                    <dd className="font-medium">{preview.calc.declaredMarginPct} %</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Margen real (PVP redondeado)</dt>
                    <dd className="font-medium">{preview.calc.realMarginPct} %</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-white p-2.5 dark:bg-surface">
                    <dt className="font-semibold text-slate-700 dark:text-slate-200">PVP final</dt>
                    <dd className="text-xl font-bold text-brand-700 dark:text-brand-400">
                      {formatCup(preview.calc.finalPrice)}
                    </dd>
                  </div>
                  {preview.calc.capPct !== null && (
                    <div className="pt-1">
                      {preview.calc.exceedsCap ? (
                        <Tag color="red">Supera el tope del {preview.calc.capPct} %</Tag>
                      ) : (
                        <Tag color="green">Cumple el tope del {preview.calc.capPct} %</Tag>
                      )}
                    </div>
                  )}
                </dl>
              ) : null}
            </div>
          </div>
        </form>
      </Card>

      <Card
        title="Registros de precio"
        subtitle={`${records.length} registro${records.length === 1 ? '' : 's'}`}
        actions={
          <Select
            className="w-44"
            value={statusFilter}
            onChange={(value) => setStatusFilter(value)}
            options={[
              { value: '', label: 'Todos los estados' },
              { value: 'active', label: 'Activos' },
              { value: 'superseded', label: 'Sustituidos' },
              { value: 'draft', label: 'Borradores' },
            ]}
          />
        }
      >
        {loading && records.length === 0 ? (
          <Loading />
        ) : records.length === 0 ? (
          <p className="text-sm text-slate-500">
            Todavía no hay registros de precio. Crea el primero a partir de una ficha de costos activa.
          </p>
        ) : (
          <Table<PriceRecord>
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={records}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            scroll={{ x: 1100 }}
          />
        )}
      </Card>
    </div>
  );
}

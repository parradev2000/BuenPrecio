import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { App, Button, Input, Modal, Select, Tag } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import {
  calculateCostItem,
  calculateCostSheet,
  COST_ITEM_TYPE_LABELS,
  COST_ITEM_TYPES,
  COST_SHEET_STATUS_LABELS,
  COST_SHEET_TEMPLATES,
  CURRENCIES,
  CURRENCY_LABELS,
  DEFAULT_COST_SHEET_REFERENCE,
  DEFAULT_ROUNDING_RULE,
  FOREIGN_CURRENCIES,
  REVIEW_FREQUENCY_MONTHS,
  ROUNDING_RULE_LABELS,
  ROUNDING_RULES,
  todayIso,
  tryDec,
  type CostItemCalculated,
  type CostItemType,
  type CostSheetStatus,
  type CurrencyCode,
  type ForeignCurrency,
  type RoundingRule,
} from '@buenprecio/shared';
import { ApiError } from '../api/client';
import {
  activateCostSheet,
  archiveCostSheet,
  createCostSheet,
  downloadCostSheetExport,
  downloadInspectionPackage,
  getCostSheet,
  getExchangeRates,
  newCostSheetVersion,
  refreshExchangeRates,
  reviewCostSheet,
  setManualExchangeRate,
  updateCostSheet,
  type BusinessFinanceOutletContext,
  type CostSheetInput,
  type CostSheetWithItems,
  type ExchangeRatesResponse,
  type RateSnapshot,
} from '../api/finance';
import type { BusinessItem } from '../api/types';
import { Alert, Loading } from '../components/ui';
import { Card, Labeled, LevelTag } from '../components/financeUi';
import { INPUT_CLASS, formatCup } from '../lib/financeFormat';
import { deleteOfflineDraft, draftKey, loadOfflineDraft, saveOfflineDraft, type OfflineDraft } from '../lib/offlineDrafts';

type ItemRow = {
  key: string;
  type: CostItemType;
  name: string;
  unitMeasure: string;
  quantity: string;
  wastePct: string;
  unitCostOriginal: string;
  currencyOriginal: CurrencyCode;
  exchangeRateSnapshot: string;
  exchangeRateSource: string;
  supplierNotes: string;
};

type FormState = {
  itemId: string | null;
  name: string;
  outputQuantity: string;
  desiredMarginPct: string;
  roundingRule: RoundingRule;
  calculationDate: string;
  reviewFrequencyMonths: number;
  normativeReference: string;
  notes: string;
  items: ItemRow[];
};

const STATUS_COLORS: Record<CostSheetStatus, string> = {
  draft: 'default',
  active: 'green',
  archived: 'default',
};

let rowSeq = 0;
function nextRowKey(): string {
  rowSeq += 1;
  return `row-${Date.now()}-${rowSeq}`;
}

function trimDecimal(value: string | null | undefined): string {
  if (!value) return '';
  if (!value.includes('.')) return value;
  return value.replace(/0+$/, '').replace(/\.$/, '');
}

function blankRow(type: CostItemType = 'material', base?: { name?: string; unitMeasure?: string }): ItemRow {
  return {
    key: nextRowKey(),
    type,
    name: base?.name ?? '',
    unitMeasure: base?.unitMeasure ?? '',
    quantity: '1',
    wastePct: '0',
    unitCostOriginal: '',
    currencyOriginal: 'CUP',
    exchangeRateSnapshot: '',
    exchangeRateSource: '',
    supplierNotes: '',
  };
}

function emptyForm(): FormState {
  return {
    itemId: null,
    name: '',
    outputQuantity: '1',
    desiredMarginPct: '20',
    roundingRule: DEFAULT_ROUNDING_RULE,
    calculationDate: todayIso(),
    reviewFrequencyMonths: REVIEW_FREQUENCY_MONTHS,
    normativeReference: DEFAULT_COST_SHEET_REFERENCE,
    notes: '',
    items: [],
  };
}

function fromSheet(sheet: CostSheetWithItems): FormState {
  return {
    itemId: sheet.itemId,
    name: sheet.name,
    outputQuantity: trimDecimal(sheet.outputQuantity),
    desiredMarginPct: trimDecimal(sheet.desiredMarginPct),
    roundingRule: sheet.roundingRule,
    calculationDate: sheet.calculationDate,
    reviewFrequencyMonths: sheet.reviewFrequencyMonths,
    normativeReference: sheet.normativeReference ?? '',
    notes: sheet.notes ?? '',
    items: sheet.items.map((item) => ({
      key: item.id,
      type: item.type,
      name: item.name,
      unitMeasure: item.unitMeasure ?? '',
      quantity: trimDecimal(item.quantity),
      wastePct: trimDecimal(item.wastePct),
      unitCostOriginal: trimDecimal(item.unitCostOriginal),
      currencyOriginal: item.currencyOriginal,
      exchangeRateSnapshot:
        item.currencyOriginal === 'CUP' ? '' : trimDecimal(item.exchangeRateSnapshot),
      exchangeRateSource: item.exchangeRateSource ?? '',
      supplierNotes: item.supplierNotes ?? '',
    })),
  };
}

function hasMeaningfulData(form: FormState): boolean {
  return (
    form.name.trim() !== '' ||
    form.notes.trim() !== '' ||
    form.items.some((row) => row.name.trim() !== '' || row.unitCostOriginal.trim() !== '')
  );
}

function toCalcInput(row: ItemRow) {
  return {
    type: row.type,
    name: row.name.trim(),
    unitMeasure: row.unitMeasure.trim() || null,
    quantity: row.quantity.trim(),
    wastePct: row.wastePct.trim() || '0',
    unitCostOriginal: row.unitCostOriginal.trim(),
    currencyOriginal: row.currencyOriginal,
    exchangeRateSnapshot: row.currencyOriginal === 'CUP' ? null : row.exchangeRateSnapshot.trim() || null,
    exchangeRateSource: row.currencyOriginal === 'CUP' ? null : row.exchangeRateSource.trim() || 'Manual',
    taxRate: null,
    supplierNotes: row.supplierNotes.trim() || null,
  };
}

type Preview = {
  calc: {
    totalDirectCost: string;
    totalIndirectCost: string;
    totalTributes: string;
    totalCost: string;
    unitCost: string;
    suggestedPrice: string;
  } | null;
  error: string | null;
  incomplete: boolean;
  rowCalcs: Array<CostItemCalculated | null>;
};

function computePreview(form: FormState): Preview {
  const rowCalcs = form.items.map((row) => {
    if (!row.name.trim() || row.unitCostOriginal.trim() === '' || row.quantity.trim() === '') return null;
    try {
      return calculateCostItem(toCalcInput(row));
    } catch {
      return null;
    }
  });
  const complete = form.items.filter((_, index) => rowCalcs[index] !== null);
  const incomplete = complete.length !== form.items.length;
  if (complete.length === 0) {
    return { calc: null, error: null, incomplete, rowCalcs };
  }
  try {
    const calc = calculateCostSheet({
      items: complete.map(toCalcInput),
      outputQuantity: form.outputQuantity.trim(),
      desiredMarginPct: form.desiredMarginPct.trim() || '0',
      roundingRule: form.roundingRule,
    });
    return { calc, error: null, incomplete, rowCalcs };
  } catch (e) {
    return {
      calc: null,
      error: e instanceof Error ? e.message : 'No se pudo calcular la ficha',
      incomplete,
      rowCalcs,
    };
  }
}

function buildPayload(form: FormState): { payload?: CostSheetInput; error?: string } {
  if (!form.name.trim()) return { error: 'Escribe el nombre de la ficha' };
  const output = tryDec(form.outputQuantity);
  if (!output || !output.gt(0)) return { error: 'La cantidad producida debe ser un número mayor a 0' };
  const margin = tryDec(form.desiredMarginPct);
  if (!margin || margin.lt(0)) return { error: 'El margen deseado debe ser un número mayor o igual a 0' };
  if (form.items.length === 0) return { error: 'Agrega al menos un ítem de costo' };
  for (let index = 0; index < form.items.length; index += 1) {
    const row = form.items[index];
    const label = `Ítem ${index + 1}`;
    if (!row.name.trim()) return { error: `${label}: escribe el nombre del ítem` };
    const quantity = tryDec(row.quantity);
    if (!quantity || !quantity.gt(0)) return { error: `${label} (${row.name.trim()}): la cantidad debe ser mayor a 0` };
    const unitCost = tryDec(row.unitCostOriginal);
    if (!unitCost || unitCost.lt(0)) {
      return { error: `${label} (${row.name.trim()}): el costo unitario debe ser un número mayor o igual a 0` };
    }
    const waste = row.wastePct.trim() === '' ? null : tryDec(row.wastePct);
    if (row.wastePct.trim() !== '' && (!waste || waste.lt(0))) {
      return { error: `${label} (${row.name.trim()}): la merma debe ser un número mayor o igual a 0` };
    }
    if (row.currencyOriginal !== 'CUP') {
      const rate = tryDec(row.exchangeRateSnapshot);
      if (!rate || !rate.gt(0)) {
        return {
          error: `${label} (${row.name.trim()}): indica la tasa de cambio a CUP para ${row.currencyOriginal}`,
        };
      }
    }
  }
  const payload: CostSheetInput = {
    itemId: form.itemId,
    name: form.name.trim(),
    outputQuantity: form.outputQuantity.trim(),
    desiredMarginPct: form.desiredMarginPct.trim(),
    roundingRule: form.roundingRule,
    calculationDate: form.calculationDate || undefined,
    reviewFrequencyMonths: form.reviewFrequencyMonths,
    normativeReference: form.normativeReference.trim() || null,
    notes: form.notes.trim() || null,
    items: form.items.map((row) => ({
      type: row.type,
      name: row.name.trim(),
      unitMeasure: row.unitMeasure.trim() || null,
      quantity: row.quantity.trim(),
      wastePct: row.wastePct.trim() || '0',
      unitCostOriginal: row.unitCostOriginal.trim(),
      currencyOriginal: row.currencyOriginal,
      exchangeRateSnapshot: row.currencyOriginal === 'CUP' ? null : row.exchangeRateSnapshot.trim() || null,
      exchangeRateSource: row.currencyOriginal === 'CUP' ? null : row.exchangeRateSource.trim() || 'Manual',
      isTaxOrContribution: row.type === 'tax_contribution',
      taxRate: null,
      supplierNotes: row.supplierNotes.trim() || null,
    })),
  };
  return { payload };
}

type BusyAction = 'save' | 'activate' | 'archive' | 'review' | 'version' | 'export' | 'inspection' | 'rates' | null;

export function CostSheetEditorPage() {
  const { businessId, sheetId } = useParams<{ businessId: string; sheetId?: string }>();
  const { business, reloadBusiness } = useOutletContext<BusinessFinanceOutletContext>();
  const navigate = useNavigate();
  const { message, modal } = App.useApp();

  const isNew = !sheetId;
  const key = draftKey(businessId ?? '', sheetId ?? null);

  const [sheet, setSheet] = useState<CostSheetWithItems | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);

  const [dirty, setDirty] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [pendingDraft, setPendingDraft] = useState<OfflineDraft<FormState> | null>(null);
  const skipAutoSaveRef = useRef(false);

  const [rateData, setRateData] = useState<ExchangeRatesResponse | null>(null);
  const [rateInputs, setRateInputs] = useState<Record<ForeignCurrency, string>>({ USD: '', MLC: '', EUR: '' });
  const [ratesOpen, setRatesOpen] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);

  const [templates, setTemplates] = useState<string[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewDate, setReviewDate] = useState(todayIso());
  const [reviewNotes, setReviewNotes] = useState('');

  const readOnly = Boolean(sheet && sheet.status !== 'draft');
  const items: BusinessItem[] = business.items ?? [];

  const applyRates = useCallback((data: ExchangeRatesResponse) => {
    setRateData(data);
    setRateInputs({
      USD: trimDecimal(data.rates.find((rate) => rate.currency === 'USD')?.rateCup),
      MLC: trimDecimal(data.rates.find((rate) => rate.currency === 'MLC')?.rateCup),
      EUR: trimDecimal(data.rates.find((rate) => rate.currency === 'EUR')?.rateCup),
    });
  }, []);

  const loadRates = useCallback(async () => {
    if (!businessId) return;
    try {
      const data = await getExchangeRates(businessId);
      applyRates(data);
      setRatesError(null);
    } catch (e) {
      setRatesError(e instanceof Error ? e.message : 'No se pudieron cargar las tasas de cambio');
    }
  }, [businessId, applyRates]);

  useEffect(() => {
    void loadRates();
  }, [loadRates]);

  const load = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    setReady(false);
    setLoadError(null);
    setFormError(null);
    skipAutoSaveRef.current = false;
    try {
      let serverForm: FormState;
      let serverUpdatedAt = Date.parse(new Date().toISOString());
      if (sheetId) {
        const res = await getCostSheet(businessId, sheetId);
        setSheet(res.costSheet);
        serverForm = fromSheet(res.costSheet);
        serverUpdatedAt = Date.parse(res.costSheet.updatedAt) || 0;
      } else {
        setSheet(null);
        serverForm = emptyForm();
      }
      setForm(serverForm);
      setDirty(false);
      setDraftSavedAt(null);
      const local = await loadOfflineDraft<FormState>(draftKey(businessId, sheetId ?? null));
      let offer = false;
      if (local) {
        if (sheetId) {
          const differsFromServer = JSON.stringify(local.payload) !== JSON.stringify(serverForm);
          offer = differsFromServer && local.savedAt > serverUpdatedAt;
        } else {
          offer = hasMeaningfulData(local.payload);
        }
      }
      setPendingDraft(offer && local ? local : null);
      setReady(true);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'No se pudo cargar la ficha');
    } finally {
      setLoading(false);
    }
  }, [businessId, sheetId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Autoguardado local (IndexedDB) para no perder el trabajo sin conexión.
  useEffect(() => {
    if (!ready || pendingDraft || readOnly || !dirty || !businessId) return;
    if (isNew && !hasMeaningfulData(form)) return;
    const timer = setTimeout(() => {
      if (skipAutoSaveRef.current) return;
      void saveOfflineDraft({
        key,
        businessId,
        sheetId: sheetId ?? null,
        payload: form,
        savedAt: Date.now(),
      }).then((ok) => {
        if (ok) setDraftSavedAt(Date.now());
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [form, ready, pendingDraft, readOnly, dirty, isNew, businessId, sheetId, key]);

  const preview = useMemo(() => computePreview(form), [form]);
  const display = useMemo(() => {
    if (preview.calc) return preview.calc;
    if (sheet) {
      return {
        totalDirectCost: sheet.totalDirectCost,
        totalIndirectCost: sheet.totalIndirectCost,
        totalTributes: sheet.totalTributes,
        totalCost: sheet.totalCost,
        unitCost: sheet.unitCost,
        suggestedPrice: sheet.suggestedPrice,
      };
    }
    return null;
  }, [preview.calc, sheet]);

  function mutate(updater: (prev: FormState) => FormState) {
    setForm((prev) => updater(prev));
    setDirty(true);
    setFormError(null);
  }

  function setField<K extends keyof FormState>(field: K, value: FormState[K]) {
    mutate((prev) => ({ ...prev, [field]: value }));
  }

  function setRow(index: number, patch: Partial<ItemRow>) {
    mutate((prev) => ({
      ...prev,
      items: prev.items.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }));
  }

  function latestRate(currency: CurrencyCode): RateSnapshot | undefined {
    if (currency === 'CUP') return undefined;
    return rateData?.rates.find((rate) => rate.currency === currency);
  }

  function changeRowCurrency(index: number, currency: CurrencyCode) {
    if (currency === 'CUP') {
      setRow(index, { currencyOriginal: currency, exchangeRateSnapshot: '', exchangeRateSource: '' });
      return;
    }
    const rate = latestRate(currency);
    setRow(index, {
      currencyOriginal: currency,
      exchangeRateSnapshot: rate ? trimDecimal(rate.rateCup) : '',
      exchangeRateSource: rate ? rate.source : 'Manual',
    });
  }

  function applyCurrentRate(index: number) {
    const row = form.items[index];
    const rate = latestRate(row.currencyOriginal);
    if (!rate) {
      message.info(`No hay una tasa registrada para ${row.currencyOriginal}. Escríbela manualmente.`);
      return;
    }
    setRow(index, { exchangeRateSnapshot: trimDecimal(rate.rateCup), exchangeRateSource: rate.source });
  }

  function addBlankRow() {
    setField('items', [...form.items, blankRow()]);
  }

  function addTemplate(templateId: string | undefined) {
    if (!templateId) return;
    const template = COST_SHEET_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
    const rows = template.items.map((item) => blankRow(item.type, { name: item.name, unitMeasure: item.unitMeasure }));
    setField('items', [...form.items, ...rows]);
    message.success(`Plantilla "${template.name}" agregada`);
  }

  function removeRow(index: number) {
    setField('items', form.items.filter((_, i) => i !== index));
  }

  function moveRow(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= form.items.length) return;
    const next = [...form.items];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setField('items', next);
  }

  function handleTemplateChange(value: string | undefined) {
    addTemplate(value);
    setTemplates([]);
  }

  async function persistLocalDraft(): Promise<boolean> {
    if (!businessId) return false;
    const ok = await saveOfflineDraft({
      key,
      businessId,
      sheetId: sheetId ?? null,
      payload: form,
      savedAt: Date.now(),
    });
    if (ok) setDraftSavedAt(Date.now());
    return ok;
  }

  async function save() {
    if (!businessId || readOnly) return;
    const built = buildPayload(form);
    if (built.error || !built.payload) {
      setFormError(built.error ?? 'Revisa los datos de la ficha');
      return;
    }
    setBusy('save');
    setFormError(null);
    try {
      if (isNew) {
        const res = await createCostSheet(businessId, built.payload);
        skipAutoSaveRef.current = true;
        await deleteOfflineDraft(key);
        setDirty(false);
        setDraftSavedAt(null);
        message.success('Ficha creada como borrador');
        navigate(`/mis-negocios/${businessId}/costos/${res.costSheet.id}`);
      } else {
        const res = await updateCostSheet(businessId, sheetId, built.payload);
        setSheet(res.costSheet);
        setForm(fromSheet(res.costSheet));
        setDirty(false);
        setDraftSavedAt(null);
        await deleteOfflineDraft(key);
        message.success('Borrador guardado');
      }
    } catch (e) {
      const offline = !(e instanceof ApiError);
      setFormError(
        offline
          ? 'Sin conexión o el servidor no responde. El borrador quedó guardado en este dispositivo.'
          : e instanceof Error
            ? e.message
            : 'No se pudo guardar la ficha',
      );
      await persistLocalDraft();
    } finally {
      setBusy(null);
    }
  }

  async function activate() {
    if (!businessId || !sheetId) return;
    setBusy('activate');
    setFormError(null);
    try {
      const res = await activateCostSheet(businessId, sheetId);
      setSheet(res.costSheet);
      setForm(fromSheet(res.costSheet));
      setDirty(false);
      await deleteOfflineDraft(key);
      message.success('Ficha activada. Se programó la próxima revisión semestral.');
      void reloadBusiness();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo activar la ficha');
    } finally {
      setBusy(null);
    }
  }

  function confirmActivate() {
    modal.confirm({
      title: 'Activar ficha de costos',
      content:
        'La ficha quedará vigente para formar precios y ya no se podrá editar directamente (deberás crear una nueva versión). Si otra versión de esta ficha estaba activa, pasará a archivada.',
      okText: 'Activar',
      cancelText: 'Cancelar',
      onOk: () => activate(),
    });
  }

  function confirmArchive() {
    if (!businessId || !sheetId) return;
    modal.confirm({
      title: 'Archivar ficha de costos',
      content: 'La ficha dejará de estar vigente y no se podrá usar para formar precios. Podrás consultarla y versionarla.',
      okText: 'Archivar',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      onOk: async () => {
        setBusy('archive');
        setFormError(null);
        try {
          const res = await archiveCostSheet(businessId, sheetId);
          setSheet(res.costSheet);
          setForm(fromSheet(res.costSheet));
          setDirty(false);
          message.success('Ficha archivada');
        } catch (e) {
          setFormError(e instanceof Error ? e.message : 'No se pudo archivar la ficha');
        } finally {
          setBusy(null);
        }
      },
    });
  }

  function confirmNewVersion() {
    if (!businessId || !sheetId || !sheet) return;
    modal.confirm({
      title: `Crear versión ${sheet.version + 1}`,
      content: 'Se creará un borrador nuevo con los mismos ítems y condiciones. La versión actual no cambia.',
      okText: 'Crear versión',
      cancelText: 'Cancelar',
      onOk: async () => {
        setBusy('version');
        setFormError(null);
        try {
          const res = await newCostSheetVersion(businessId, sheetId);
          message.success(`Versión ${res.costSheet.version} creada como borrador`);
          navigate(`/mis-negocios/${businessId}/costos/${res.costSheet.id}`);
        } catch (e) {
          setFormError(e instanceof Error ? e.message : 'No se pudo crear la nueva versión');
        } finally {
          setBusy(null);
        }
      },
    });
  }

  async function submitReview() {
    if (!businessId || !sheetId) return;
    setBusy('review');
    setFormError(null);
    try {
      const res = await reviewCostSheet(businessId, sheetId, {
        reviewDate: reviewDate || undefined,
        notes: reviewNotes.trim() || null,
      });
      setSheet(res.costSheet);
      setReviewOpen(false);
      setReviewNotes('');
      message.success('Revisión registrada');
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo registrar la revisión');
    } finally {
      setBusy(null);
    }
  }

  async function exportSheet(format: 'pdf' | 'csv') {
    if (!businessId || !sheetId || !sheet) return;
    setBusy('export');
    setFormError(null);
    try {
      await downloadCostSheetExport(
        businessId,
        sheetId,
        format,
        `ficha-costos-${sheet.name}-v${sheet.version}`,
      );
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo exportar la ficha');
    } finally {
      setBusy(null);
    }
  }

  async function exportInspection() {
    if (!businessId || !sheetId || !sheet) return;
    setBusy('inspection');
    setFormError(null);
    try {
      await downloadInspectionPackage(
        businessId,
        sheetId,
        `expediente-inspeccion-${sheet.name}-v${sheet.version}`,
      );
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'No se pudo generar el expediente');
    } finally {
      setBusy(null);
    }
  }

  async function saveManualRate(currency: ForeignCurrency) {
    if (!businessId) return;
    const value = rateInputs[currency].trim();
    const parsed = tryDec(value);
    if (!parsed || !parsed.gt(0)) {
      setRatesError(`Indica una tasa mayor a 0 para ${currency}`);
      return;
    }
    setBusy('rates');
    setRatesError(null);
    try {
      const res = await setManualExchangeRate(businessId, currency, value);
      applyRates(res);
      message.success(`Tasa ${currency} guardada: ${trimDecimal(res.rate.rateCup)} CUP`);
    } catch (e) {
      setRatesError(e instanceof Error ? e.message : 'No se pudo guardar la tasa');
    } finally {
      setBusy(null);
    }
  }

  async function updateRatesFromElToque() {
    if (!businessId) return;
    setBusy('rates');
    setRatesError(null);
    try {
      const res = await refreshExchangeRates(businessId);
      applyRates(res);
      message.success('Tasas actualizadas desde elTOQUE');
    } catch (e) {
      setRatesError(e instanceof Error ? e.message : 'No se pudieron actualizar las tasas');
    } finally {
      setBusy(null);
    }
  }

  function restoreDraft() {
    if (!pendingDraft) return;
    setForm(pendingDraft.payload);
    setDraftSavedAt(pendingDraft.savedAt);
    setPendingDraft(null);
    setDirty(true);
    setFormError(null);
    message.info('Borrador local recuperado');
  }

  async function discardDraft() {
    await deleteOfflineDraft(key);
    setPendingDraft(null);
    setDraftSavedAt(null);
  }

  if (loading) {
    return <Loading />;
  }
  if (loadError) {
    return (
      <div className="space-y-3">
        <Link to={`/mis-negocios/${businessId}/costos`} className="text-sm font-medium text-brand-700 dark:text-brand-400">
          ← Volver a fichas de costos
        </Link>
        <Alert kind="error">{loadError}</Alert>
      </div>
    );
  }

  const basePath = `/mis-negocios/${businessId}/costos`;
  const rateByCurrency = (currency: ForeignCurrency) => rateData?.rates.find((rate) => rate.currency === currency);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={basePath} className="text-sm font-medium text-brand-700 hover:text-brand-800 dark:text-brand-400">
            ← Volver a fichas de costos
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              {isNew ? 'Nueva ficha de costos' : sheet?.name}
            </h2>
            {sheet && <Tag>v{sheet.version}</Tag>}
            {sheet && (
              <Tag color={STATUS_COLORS[sheet.status]}>{COST_SHEET_STATUS_LABELS[sheet.status]}</Tag>
            )}
            {sheet && sheet.status === 'active' && (
              <LevelTag level={sheet.reviewAlert.level} days={sheet.reviewAlert.days} />
            )}
          </div>
          {sheet && (
            <p className="mt-1 text-xs text-slate-500">
              Cálculo: {sheet.calculationDate} · Última revisión: {sheet.lastReviewDate ?? '—'} · Próxima revisión:{' '}
              {sheet.nextReviewDate}
              {sheet.itemName ? ` · Producto: ${sheet.itemName}` : ''}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setRatesOpen((value) => !value)}>Tasas de cambio</Button>
          {sheet && sheetId && (
            <>
              <Button loading={busy === 'export'} onClick={() => void exportSheet('pdf')}>
                PDF
              </Button>
              <Button loading={busy === 'export'} onClick={() => void exportSheet('csv')}>
                CSV
              </Button>
              <Button
                loading={busy === 'inspection'}
                disabled={sheet.status !== 'active'}
                title={sheet.status !== 'active' ? 'Disponible solo para fichas activas' : undefined}
                onClick={() => void exportInspection()}
              >
                Expediente de inspección
              </Button>
            </>
          )}
        </div>
      </div>

      {ratesOpen && (
        <Card
          title="Tasas de cambio (CUP por 1 unidad de divisa)"
          subtitle="Se guarda una instantánea de la tasa en cada ítem de costo en divisas."
          actions={
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={busy === 'rates'}
              onClick={() => void updateRatesFromElToque()}
            >
              Actualizar elTOQUE
            </Button>
          }
        >
          {ratesError && <Alert kind="error">{ratesError}</Alert>}
          {rateData && !rateData.sourceConfigured && (
            <Alert kind="info">
              elTOQUE no está configurado en este entorno. Puedes registrar tasas manuales; se usarán como
              instantánea al agregar ítems en divisas.
            </Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {FOREIGN_CURRENCIES.map((currency) => {
              const current = rateByCurrency(currency);
              return (
                <div key={currency} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <Labeled label={`${currency} → CUP`}>
                    <div className="flex gap-2">
                      <input
                        className={INPUT_CLASS}
                        inputMode="decimal"
                        value={rateInputs[currency]}
                        placeholder="Tasa en CUP"
                        onChange={(e) =>
                          setRateInputs((prev) => ({ ...prev, [currency]: e.target.value }))
                        }
                      />
                      <Button
                        size="small"
                        loading={busy === 'rates'}
                        onClick={() => void saveManualRate(currency)}
                      >
                        Guardar
                      </Button>
                    </div>
                  </Labeled>
                  <p className="text-xs text-slate-500">
                    {current
                      ? `Vigente: ${trimDecimal(current.rateCup)} CUP · ${current.source}`
                      : 'Sin tasa registrada'}
                  </p>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {pendingDraft && (
        <Alert kind="info">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Encontramos un borrador guardado en este dispositivo el{' '}
              {new Date(pendingDraft.savedAt).toLocaleString('es-CU')}. ¿Quieres recuperarlo?
            </span>
            <span className="flex gap-2">
              <Button size="small" type="primary" onClick={restoreDraft}>
                Recuperar
              </Button>
              <Button size="small" onClick={() => void discardDraft()}>
                Descartar
              </Button>
            </span>
          </div>
        </Alert>
      )}

      {readOnly && sheet && (
        <Alert kind="info">
          Esta ficha está {COST_SHEET_STATUS_LABELS[sheet.status].toLowerCase()} y es de solo lectura. Crea una nueva
          versión para modificar costos o márgenes.
        </Alert>
      )}
      {formError && <Alert kind="error">{formError}</Alert>}

      <Card
        title="Datos generales"
        actions={
          <span className="text-xs text-slate-500">
            {draftSavedAt ? `Borrador local guardado ${new Date(draftSavedAt).toLocaleTimeString('es-CU')}` : ''}
          </span>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Labeled label="Nombre de la ficha *" className="lg:col-span-2">
            <Input
              value={form.name}
              disabled={readOnly}
              maxLength={200}
              placeholder="Ej. Pan sobado de 500 g (ficha mensual)"
              onChange={(e) => setField('name', e.target.value)}
            />
          </Labeled>
          <Labeled label="Producto del catálogo (opcional)" hint="Vincula la ficha con un producto para formar su precio.">
            <Select
              className="w-full"
              allowClear
              disabled={readOnly}
              value={form.itemId ?? undefined}
              placeholder="Sin vínculo"
              onChange={(value) => setField('itemId', (value as string | undefined) ?? null)}
              options={items.map((item) => ({
                value: item.id,
                label: `${item.name}${item.regulated ? ' · regulado' : ''} · ${formatCup(item.price)}`,
              }))}
            />
          </Labeled>
          <Labeled label="Cantidad producida en el período *">
            <input
              className={INPUT_CLASS}
              inputMode="decimal"
              disabled={readOnly}
              value={form.outputQuantity}
              onChange={(e) => setField('outputQuantity', e.target.value)}
            />
          </Labeled>
          <Labeled label="Margen deseado (%) *" hint="Margen como markup sobre el costo unitario.">
            <input
              className={INPUT_CLASS}
              inputMode="decimal"
              disabled={readOnly}
              value={form.desiredMarginPct}
              onChange={(e) => setField('desiredMarginPct', e.target.value)}
            />
          </Labeled>
          <Labeled label="Redondeo del PVP">
            <Select
              className="w-full"
              disabled={readOnly}
              value={form.roundingRule}
              onChange={(value) => setField('roundingRule', value as RoundingRule)}
              options={ROUNDING_RULES.map((rule) => ({ value: rule, label: ROUNDING_RULE_LABELS[rule] }))}
            />
          </Labeled>
          <Labeled label="Fecha de cálculo">
            <input
              type="date"
              className={INPUT_CLASS}
              disabled={readOnly}
              value={form.calculationDate}
              onChange={(e) => setField('calculationDate', e.target.value)}
            />
          </Labeled>
          <Labeled label="Revisión cada (meses)">
            <input
              type="number"
              min={1}
              max={60}
              className={INPUT_CLASS}
              disabled={readOnly}
              value={form.reviewFrequencyMonths}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                setField('reviewFrequencyMonths', Number.isFinite(parsed) ? parsed : 1);
              }}
            />
          </Labeled>
          <Labeled label="Referencia normativa">
            <Input
              value={form.normativeReference}
              disabled={readOnly}
              maxLength={300}
              onChange={(e) => setField('normativeReference', e.target.value)}
            />
          </Labeled>
          <Labeled label="Notas" className="sm:col-span-2 lg:col-span-3">
            <Input.TextArea
              rows={2}
              value={form.notes}
              disabled={readOnly}
              maxLength={2000}
              placeholder="Supuestos, período de cálculo, observaciones para la inspección…"
              onChange={(e) => setField('notes', e.target.value)}
            />
          </Labeled>
        </div>
      </Card>

      <Card
        title="Ítems de costo"
        subtitle="Cada ítem indica cantidad, merma, costo unitario y moneda. En divisas se requiere la tasa a CUP."
        actions={
          !readOnly ? (
            <>
              <Select
                className="w-56"
                placeholder="Insertar ítems de plantilla…"
                value={templates[0]}
                onChange={handleTemplateChange}
                options={COST_SHEET_TEMPLATES.map((template) => ({
                  value: template.id,
                  label: template.name,
                }))}
              />
              <Button icon={<PlusOutlined />} onClick={addBlankRow}>
                Agregar ítem
              </Button>
            </>
          ) : undefined
        }
      >
        {form.items.length === 0 ? (
          <p className="text-sm text-slate-500">
            No hay ítems todavía. Agrega uno o usa una plantilla (gastronomía, servicios, comercio).
          </p>
        ) : (
          <div className="space-y-3">
            {form.items.map((row, index) => {
              const rowCalc = preview.rowCalcs[index];
              const rate = row.currencyOriginal === 'CUP' ? null : latestRate(row.currencyOriginal);
              return (
                <div
                  key={row.key}
                  className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Ítem {index + 1} · {COST_ITEM_TYPE_LABELS[row.type]}
                    </span>
                    {!readOnly && (
                      <div className="flex items-center gap-1">
                        <Button
                          size="small"
                          type="text"
                          icon={<ArrowUpOutlined />}
                          aria-label="Subir ítem"
                          disabled={index === 0}
                          onClick={() => moveRow(index, -1)}
                        />
                        <Button
                          size="small"
                          type="text"
                          icon={<ArrowDownOutlined />}
                          aria-label="Bajar ítem"
                          disabled={index === form.items.length - 1}
                          onClick={() => moveRow(index, 1)}
                        />
                        <Button
                          size="small"
                          danger
                          type="text"
                          icon={<DeleteOutlined />}
                          onClick={() => removeRow(index)}
                        >
                          Quitar
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Labeled label="Tipo">
                      <Select
                        className="w-full"
                        disabled={readOnly}
                        value={row.type}
                        onChange={(value) => setRow(index, { type: value as CostItemType })}
                        options={COST_ITEM_TYPES.map((type) => ({
                          value: type,
                          label: COST_ITEM_TYPE_LABELS[type],
                        }))}
                      />
                    </Labeled>
                    <Labeled label="Nombre *" className="lg:col-span-2">
                      <Input
                        value={row.name}
                        disabled={readOnly}
                        maxLength={200}
                        placeholder="Ej. Harina de trigo"
                        onChange={(e) => setRow(index, { name: e.target.value })}
                      />
                    </Labeled>
                    <Labeled label="Unidad de medida">
                      <Input
                        value={row.unitMeasure}
                        disabled={readOnly}
                        maxLength={40}
                        placeholder="kg, hora, unidad…"
                        onChange={(e) => setRow(index, { unitMeasure: e.target.value })}
                      />
                    </Labeled>
                    <Labeled label="Cantidad *">
                      <input
                        className={INPUT_CLASS}
                        inputMode="decimal"
                        disabled={readOnly}
                        value={row.quantity}
                        onChange={(e) => setRow(index, { quantity: e.target.value })}
                      />
                    </Labeled>
                    <Labeled label="Merma (%)">
                      <input
                        className={INPUT_CLASS}
                        inputMode="decimal"
                        disabled={readOnly}
                        value={row.wastePct}
                        onChange={(e) => setRow(index, { wastePct: e.target.value })}
                      />
                    </Labeled>
                    <Labeled label="Costo unitario *">
                      <input
                        className={INPUT_CLASS}
                        inputMode="decimal"
                        disabled={readOnly}
                        value={row.unitCostOriginal}
                        onChange={(e) => setRow(index, { unitCostOriginal: e.target.value })}
                      />
                    </Labeled>
                    <Labeled label="Moneda">
                      <Select
                        className="w-full"
                        disabled={readOnly}
                        value={row.currencyOriginal}
                        onChange={(value) => changeRowCurrency(index, value as CurrencyCode)}
                        options={CURRENCIES.map((currency) => ({
                          value: currency,
                          label: CURRENCY_LABELS[currency],
                        }))}
                      />
                    </Labeled>
                    <Labeled
                      label={`Tasa a CUP${row.currencyOriginal === 'CUP' ? ' (moneda nacional)' : ' *'}`}
                      hint={
                        row.currencyOriginal === 'CUP'
                          ? undefined
                          : rate
                            ? `Tasa vigente ${trimDecimal(rate.rateCup)} (${rate.source})`
                            : 'Sin tasa vigente: escríbela manualmente'
                      }
                    >
                      <div className="flex gap-2">
                        <input
                          className={INPUT_CLASS}
                          inputMode="decimal"
                          disabled={readOnly || row.currencyOriginal === 'CUP'}
                          placeholder={row.currencyOriginal === 'CUP' ? '1' : 'CUP por 1 unidad'}
                          value={row.currencyOriginal === 'CUP' ? '1' : row.exchangeRateSnapshot}
                          onChange={(e) => setRow(index, { exchangeRateSnapshot: e.target.value })}
                        />
                        {row.currencyOriginal !== 'CUP' && !readOnly && rate && (
                          <Button size="small" onClick={() => applyCurrentRate(index)}>
                            Tasa actual
                          </Button>
                        )}
                      </div>
                    </Labeled>
                    <Labeled label="Costo total (CUP)">
                      <div className="flex h-[34px] items-center text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {rowCalc ? formatCup(rowCalc.totalCost) : '—'}
                      </div>
                      {rowCalc && (
                        <span className="block text-xs text-slate-500">
                          Unitario en CUP: {formatCup(rowCalc.unitCostCup)} · Tasa {trimDecimal(rowCalc.exchangeRateSnapshot)}
                        </span>
                      )}
                    </Labeled>
                    <Labeled label="Nota del proveedor / detalle" className="sm:col-span-2 lg:col-span-3">
                      <Input
                        value={row.supplierNotes}
                        disabled={readOnly}
                        maxLength={500}
                        placeholder="Opcional"
                        onChange={(e) => setRow(index, { supplierNotes: e.target.value })}
                      />
                    </Labeled>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {preview.incomplete && form.items.length > 0 && (
          <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
            Hay ítems incompletos (sin nombre, cantidad o costo unitario): el cálculo previo solo incluye los ítems
            completos hasta que los termines.
          </p>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Cálculo de la ficha">
          {preview.error && <Alert kind="error">{preview.error}</Alert>}
          {!display ? (
            <p className="text-sm text-slate-500">Completa al menos un ítem para ver el costo y el PVP sugerido.</p>
          ) : (
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Costos directos</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatCup(display.totalDirectCost)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Costos indirectos</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatCup(display.totalIndirectCost)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Tributos y contribuciones</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatCup(display.totalTributes)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 dark:border-slate-700">
                <dt className="font-medium text-slate-700 dark:text-slate-200">Costo total del período</dt>
                <dd className="font-semibold text-slate-900 dark:text-slate-100">{formatCup(display.totalCost)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Costo unitario</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{formatCup(display.unitCost)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl bg-brand-50 p-3 dark:bg-brand-900/20">
                <dt className="font-semibold text-brand-800 dark:text-brand-300">PVP sugerido</dt>
                <dd className="text-xl font-bold text-brand-700 dark:text-brand-400">{formatCup(display.suggestedPrice)}</dd>
              </div>
            </dl>
          )}
        </Card>

        <Card title="Acciones de la ficha">
          <div className="flex flex-wrap gap-2">
            {!readOnly && (
              <Button type="primary" icon={<SaveOutlined />} loading={busy === 'save'} onClick={() => void save()}>
                {isNew ? 'Guardar como borrador' : 'Guardar cambios'}
              </Button>
            )}
            {sheet && sheet.status === 'draft' && (
              <>
                <Button type="primary" ghost loading={busy === 'activate'} onClick={confirmActivate}>
                  Activar ficha
                </Button>
                <Button danger loading={busy === 'archive'} onClick={confirmArchive}>
                  Archivar
                </Button>
              </>
            )}
            {sheet && sheet.status === 'active' && sheetId && (
              <>
                <Button
                  onClick={() => {
                    setReviewDate(todayIso());
                    setReviewNotes('');
                    setReviewOpen(true);
                  }}
                >
                  Registrar revisión semestral
                </Button>
                <Button type="primary" ghost loading={busy === 'version'} onClick={confirmNewVersion}>
                  Nueva versión
                </Button>
                <Button danger loading={busy === 'archive'} onClick={confirmArchive}>
                  Archivar
                </Button>
              </>
            )}
            {sheet && sheet.status === 'archived' && (
              <Button type="primary" ghost loading={busy === 'version'} onClick={confirmNewVersion}>
                Crear nueva versión
              </Button>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {isNew
              ? 'El borrador aún no se ha guardado en el servidor. Mientras escribes se guarda una copia local en este dispositivo.'
              : readOnly
                ? `Versión ${sheet?.version}: ${sheet ? COST_SHEET_STATUS_LABELS[sheet.status] : ''}. Las fichas activas no se editan directamente para conservar la trazabilidad.`
                : 'Puedes guardar el borrador las veces que necesites; al activarlo se registra la fecha y la próxima revisión semestral.'}
          </p>
        </Card>
      </div>

      <Modal
        title="Registrar revisión semestral"
        open={reviewOpen}
        confirmLoading={busy === 'review'}
        okText="Registrar revisión"
        cancelText="Cancelar"
        onOk={() => void submitReview()}
        onCancel={() => setReviewOpen(false)}
        destroyOnHidden
      >
        <p className="mb-3 text-sm text-slate-500">
          La próxima revisión se programará automáticamente {sheet?.reviewFrequencyMonths ?? REVIEW_FREQUENCY_MONTHS}{' '}
          meses después de la fecha indicada.
        </p>
        <Labeled label="Fecha de revisión">
          <input
            type="date"
            className={INPUT_CLASS}
            value={reviewDate}
            onChange={(e) => setReviewDate(e.target.value)}
          />
        </Labeled>
        <Labeled label="Notas de la revisión" className="mt-3">
          <Input.TextArea
            rows={3}
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            maxLength={2000}
            placeholder="Ej. Se verificaron precios de materias primas; sin cambios."
          />
        </Labeled>
      </Modal>
    </div>
  );
}

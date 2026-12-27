import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import { App, Button, Input, Modal, Select, Table, Tag, type TableColumnsType } from 'antd';
import { CloudUploadOutlined, DeleteOutlined, LinkOutlined, ReloadOutlined } from '@ant-design/icons';
import {
  DOCUMENT_LINK_ENTITY_LABELS,
  DOCUMENT_LINK_ENTITY_TYPES,
  DOCUMENT_MIME_LABELS,
  DOCUMENT_MIME_TYPES,
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPES,
  DOCUMENT_VISIBILITIES,
  DOCUMENT_VISIBILITY_LABELS,
  DOCUMENTS_MAX_BYTES,
  TAX_TYPE_LABELS,
  type DocumentLinkEntityType,
  type DocumentMimeType,
  type DocumentType,
  type DocumentVisibility,
} from '@buenprecio/shared';
import {
  addDocumentLink,
  createDocument,
  deleteDocument,
  downloadDocument,
  getDocument,
  listCostSheets,
  listDocuments,
  listPriceRecords,
  listTaxObligations,
  removeDocumentLink,
  requestDocumentUploadTarget,
  updateDocument,
  uploadDocumentFile,
  type BusinessDocument,
  type BusinessFinanceOutletContext,
  type CostSheetListItem,
  type DocumentLink,
  type PriceRecord,
  type TaxObligation,
} from '../api/finance';
import { Alert, EmptyState, Loading } from '../components/ui';
import { Card, Labeled, LevelTag } from '../components/financeUi';
import { INPUT_CLASS, formatBytes, formatCup } from '../lib/financeFormat';

type UploadForm = {
  docType: DocumentType;
  title: string;
  docNumber: string;
  issuingAuthority: string;
  issueDate: string;
  expiryDate: string;
  visibility: DocumentVisibility;
};

const EMPTY_UPLOAD: UploadForm = {
  docType: 'license',
  title: '',
  docNumber: '',
  issuingAuthority: '',
  issueDate: '',
  expiryDate: '',
  visibility: 'private',
};

const ACCEPT_ATTR = DOCUMENT_MIME_TYPES.join(',');

function detectMime(file: File): DocumentMimeType | null {
  if ((DOCUMENT_MIME_TYPES as readonly string[]).includes(file.type)) {
    return file.type as DocumentMimeType;
  }
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return null;
}

async function sha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

type EditForm = {
  docType: DocumentType;
  title: string;
  docNumber: string;
  issuingAuthority: string;
  issueDate: string;
  expiryDate: string;
  visibility: DocumentVisibility;
};

type LinkTargets = {
  sheets: CostSheetListItem[];
  records: PriceRecord[];
  taxes: TaxObligation[];
};

export function DocumentsPage() {
  const { business } = useOutletContext<BusinessFinanceOutletContext>();
  const businessId = business.id;
  const { message, modal } = App.useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [expiryFilter, setExpiryFilter] = useState('');
  const [query, setQuery] = useState('');

  const [form, setForm] = useState<UploadForm>(EMPTY_UPLOAD);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [editing, setEditing] = useState<BusinessDocument | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [linksDoc, setLinksDoc] = useState<BusinessDocument | null>(null);
  const [links, setLinks] = useState<DocumentLink[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [targets, setTargets] = useState<LinkTargets | null>(null);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [linkType, setLinkType] = useState<DocumentLinkEntityType>('cost_sheet');
  const [linkEntityId, setLinkEntityId] = useState<string | undefined>(undefined);
  const [linkBusy, setLinkBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listDocuments(businessId, {
        docType: docTypeFilter || undefined,
        expiry: expiryFilter || undefined,
      });
      setDocuments(res.items);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los documentos');
    } finally {
      setLoading(false);
    }
  }, [businessId, docTypeFilter, expiryFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (doc) =>
        doc.title.toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q) ||
        (doc.docNumber ?? '').toLowerCase().includes(q) ||
        (doc.issuingAuthority ?? '').toLowerCase().includes(q),
    );
  }, [documents, query]);

  const expiredCount = useMemo(
    () => documents.filter((doc) => doc.expiryAlert.level === 'expired').length,
    [documents],
  );
  const dueSoonCount = useMemo(
    () => documents.filter((doc) => doc.expiryAlert.level !== 'expired' && doc.expiryAlert.level !== 'ok').length,
    [documents],
  );

  function setField<K extends keyof UploadForm>(field: K, value: UploadForm[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setUploadError(null);
  }

  function pickFile(next: File | null) {
    setFileError(null);
    setUploadError(null);
    if (!next) {
      setFile(null);
      return;
    }
    if (next.size === 0) {
      setFileError('El archivo está vacío');
      setFile(null);
      return;
    }
    if (next.size > DOCUMENTS_MAX_BYTES) {
      setFileError(`El archivo supera el tamaño máximo (${formatBytes(DOCUMENTS_MAX_BYTES)})`);
      setFile(null);
      return;
    }
    if (!detectMime(next)) {
      setFileError('Solo se permiten archivos PDF, JPEG, PNG o WebP');
      setFile(null);
      return;
    }
    setFile(next);
    setForm((prev) => ({
      ...prev,
      title: prev.title.trim() ? prev.title : next.name.replace(/\.[^.]+$/, '').slice(0, 200),
    }));
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files?.[0] ?? null;
    pickFile(dropped);
  }

  function resetUpload() {
    setForm(EMPTY_UPLOAD);
    setFile(null);
    setFileError(null);
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function submitUpload(event: FormEvent) {
    event.preventDefault();
    setUploadError(null);
    if (!file) {
      setFileError('Selecciona un archivo para subir');
      return;
    }
    const mimeType = detectMime(file);
    if (!mimeType) {
      setFileError('Solo se permiten archivos PDF, JPEG, PNG o WebP');
      return;
    }
    if (!form.title.trim()) {
      setUploadError('Escribe un título para el documento');
      return;
    }
    if (form.issueDate && form.expiryDate && form.expiryDate < form.issueDate) {
      setUploadError('La fecha de vencimiento no puede ser anterior a la fecha de emisión');
      return;
    }
    setUploading(true);
    try {
      const checksum = await sha256Hex(file);
      const target = await requestDocumentUploadTarget(businessId, {
        fileName: file.name,
        fileSize: file.size,
        mimeType,
      });
      await uploadDocumentFile(target, file);
      await createDocument(businessId, {
        docType: form.docType,
        title: form.title.trim(),
        docNumber: form.docNumber.trim() || null,
        issuingAuthority: form.issuingAuthority.trim() || null,
        issueDate: form.issueDate || null,
        expiryDate: form.expiryDate || null,
        fileKey: target.fileKey,
        fileName: file.name,
        fileSize: file.size,
        mimeType,
        checksum,
        visibility: form.visibility,
      });
      message.success('Documento registrado y guardado en el expediente');
      resetUpload();
      await load();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : 'No se pudo subir el documento');
    } finally {
      setUploading(false);
    }
  }

  async function download(doc: BusinessDocument) {
    setDownloadingId(doc.id);
    try {
      await downloadDocument(businessId, doc);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'No se pudo descargar el archivo');
    } finally {
      setDownloadingId(null);
    }
  }

  function startEdit(doc: BusinessDocument) {
    setEditing(doc);
    setEditError(null);
    setEditForm({
      docType: doc.docType,
      title: doc.title,
      docNumber: doc.docNumber ?? '',
      issuingAuthority: doc.issuingAuthority ?? '',
      issueDate: doc.issueDate ?? '',
      expiryDate: doc.expiryDate ?? '',
      visibility: doc.visibility,
    });
  }

  async function saveEdit() {
    if (!editing || !editForm) return;
    setEditError(null);
    if (!editForm.title.trim()) {
      setEditError('Escribe un título para el documento');
      return;
    }
    if (editForm.issueDate && editForm.expiryDate && editForm.expiryDate < editForm.issueDate) {
      setEditError('La fecha de vencimiento no puede ser anterior a la fecha de emisión');
      return;
    }
    setSavingEdit(true);
    try {
      await updateDocument(businessId, editing.id, {
        docType: editForm.docType,
        title: editForm.title.trim(),
        docNumber: editForm.docNumber.trim() || null,
        issuingAuthority: editForm.issuingAuthority.trim() || null,
        issueDate: editForm.issueDate || null,
        expiryDate: editForm.expiryDate || null,
        visibility: editForm.visibility,
      });
      message.success('Documento actualizado');
      setEditing(null);
      setEditForm(null);
      await load();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'No se pudo actualizar el documento');
    } finally {
      setSavingEdit(false);
    }
  }

  function confirmRemove(doc: BusinessDocument) {
    modal.confirm({
      title: `¿Eliminar "${doc.title}"?`,
      content: 'Se borrará el registro y el archivo del almacenamiento. Esta acción no se puede deshacer.',
      okText: 'Eliminar',
      okButtonProps: { danger: true },
      cancelText: 'Cancelar',
      onOk: async () => {
        try {
          await deleteDocument(businessId, doc.id);
          message.success('Documento eliminado');
          await load();
        } catch (e) {
          message.error(e instanceof Error ? e.message : 'No se pudo eliminar el documento');
        }
      },
    });
  }

  async function openLinks(doc: BusinessDocument) {
    setLinksDoc(doc);
    setLinks([]);
    setLinksError(null);
    setLinkEntityId(undefined);
    setLinksLoading(true);
    setTargetsLoading(true);
    try {
      const detail = await getDocument(businessId, doc.id);
      setLinks(detail.document.links ?? []);
    } catch (e) {
      setLinksError(e instanceof Error ? e.message : 'No se pudieron cargar los vínculos');
    } finally {
      setLinksLoading(false);
    }
    try {
      const [sheets, records, taxes] = await Promise.all([
        listCostSheets(businessId, { pageSize: 100 }),
        listPriceRecords(businessId),
        listTaxObligations(businessId),
      ]);
      setTargets({ sheets: sheets.items, records: records.items, taxes: taxes.items });
    } catch (e) {
      setLinksError(e instanceof Error ? e.message : 'No se pudieron cargar los registros vinculables');
    } finally {
      setTargetsLoading(false);
    }
  }

  function closeLinks() {
    setLinksDoc(null);
    setLinks([]);
    setLinksError(null);
    setTargets(null);
    setLinkEntityId(undefined);
  }

  async function refreshLinksAndList() {
    if (!linksDoc) return;
    await load();
    const detail = await getDocument(businessId, linksDoc.id);
    setLinks(detail.document.links ?? []);
  }

  async function addLink() {
    if (!linksDoc || !linkEntityId) return;
    setLinkBusy(true);
    setLinksError(null);
    try {
      await addDocumentLink(businessId, linksDoc.id, { entityType: linkType, entityId: linkEntityId });
      setLinkEntityId(undefined);
      message.success('Vínculo agregado');
      await refreshLinksAndList();
    } catch (e) {
      setLinksError(e instanceof Error ? e.message : 'No se pudo agregar el vínculo');
    } finally {
      setLinkBusy(false);
    }
  }

  async function removeLink(link: DocumentLink) {
    if (!linksDoc) return;
    setLinkBusy(true);
    setLinksError(null);
    try {
      await removeDocumentLink(businessId, linksDoc.id, link.id);
      message.success('Vínculo eliminado');
      await refreshLinksAndList();
    } catch (e) {
      setLinksError(e instanceof Error ? e.message : 'No se pudo eliminar el vínculo');
    } finally {
      setLinkBusy(false);
    }
  }

  const linkOptions = useMemo(() => {
    if (!targets) return [];
    if (linkType === 'cost_sheet') {
      return targets.sheets.map((sheet) => ({
        value: sheet.id,
        label: `${sheet.name} v${sheet.version}`,
      }));
    }
    if (linkType === 'price_record') {
      return targets.records.map((record) => ({
        value: record.id,
        label: `${record.itemName ?? 'Sin producto'} · ${formatCup(record.finalPrice)}`,
      }));
    }
    return targets.taxes.map((tax) => ({
      value: tax.id,
      label: `${TAX_TYPE_LABELS[tax.taxType] ?? tax.taxType} ${tax.period} · ${formatCup(tax.amount)}`,
    }));
  }, [targets, linkType]);

  const columns: TableColumnsType<BusinessDocument> = [
    {
      title: 'Documento',
      key: 'title',
      render: (_value, row) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{row.title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-slate-500">
            <Tag>{DOCUMENT_TYPE_LABELS[row.docType] ?? row.docType}</Tag>
            {row.docNumber && <span>N.º {row.docNumber}</span>}
            {row.issuingAuthority && <span>· {row.issuingAuthority}</span>}
          </div>
        </div>
      ),
    },
    {
      title: 'Archivo',
      key: 'file',
      render: (_value, row) => (
        <div className="text-sm">
          <div className="max-w-[180px] truncate text-slate-700 dark:text-slate-200" title={row.fileName}>
            {row.fileName}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {DOCUMENT_MIME_LABELS[row.mimeType] ?? row.mimeType} · {formatBytes(row.fileSize)}
          </div>
        </div>
      ),
    },
    {
      title: 'Fechas',
      key: 'dates',
      render: (_value, row) => (
        <div className="text-xs">
          <div>Emisión: {row.issueDate ?? '—'}</div>
          <div>Vence: {row.expiryDate ?? 'sin vencimiento'}</div>
          {row.expiryDate && row.expiryAlert.level !== 'ok' && (
            <div className="mt-1">
              <LevelTag level={row.expiryAlert.level} days={row.expiryAlert.days} />
            </div>
          )}
        </div>
      ),
    },
    {
      title: 'Visibilidad',
      key: 'visibility',
      render: (_value, row) => (
        <div className="flex flex-col items-start gap-1">
          <Tag color={row.visibility === 'private' ? 'default' : 'blue'}>
            {DOCUMENT_VISIBILITY_LABELS[row.visibility] ?? row.visibility}
          </Tag>
          {row.links && row.links.length > 0 && (
            <span className="text-xs text-slate-500">
              {row.links.length} vínculo{row.links.length === 1 ? '' : 's'}
            </span>
          )}
        </div>
      ),
    },
    {
      title: 'Acciones',
      key: 'actions',
      render: (_value, row) => (
        <div className="flex flex-wrap gap-2">
          <Button size="small" type="primary" loading={downloadingId === row.id} onClick={() => void download(row)}>
            Descargar
          </Button>
          <Button size="small" icon={<LinkOutlined />} onClick={() => void openLinks(row)}>
            Vínculos
          </Button>
          <Button size="small" onClick={() => startEdit(row)}>
            Editar
          </Button>
          <Button size="small" danger icon={<DeleteOutlined />} onClick={() => confirmRemove(row)}>
            Eliminar
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Documentos del negocio</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Licencias, permisos, patentes, contratos y comprobantes. Formatos PDF, JPEG, PNG o WebP hasta{' '}
            {formatBytes(DOCUMENTS_MAX_BYTES)}. El archivo se guarda en almacenamiento privado y se descarga con enlace
            firmado.
          </p>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
          Actualizar
        </Button>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {(expiredCount > 0 || dueSoonCount > 0) && (
        <Alert kind={expiredCount > 0 ? 'error' : 'info'}>
          {expiredCount > 0 && (
            <span>
              {expiredCount} documento{expiredCount === 1 ? '' : 's'} vencido{expiredCount === 1 ? '' : 's'}.
            </span>
          )}{' '}
          {dueSoonCount > 0 && (
            <span>
              {dueSoonCount} documento{dueSoonCount === 1 ? '' : 's'} próximo{dueSoonCount === 1 ? '' : 's'} a vencer en
              los próximos 30 días.
            </span>
          )}
        </Alert>
      )}

      <Card title="Subir documento" subtitle="Selecciona o arrastra el archivo y completa sus datos.">
        <form onSubmit={submitUpload}>
          {uploadError && <Alert kind="error">{uploadError}</Alert>}
          <div className="grid gap-4 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`flex min-h-[170px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center transition ${
                  dragging
                    ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/20'
                    : 'border-slate-300 hover:border-brand-400 dark:border-slate-600'
                }`}
              >
                <CloudUploadOutlined className="text-3xl text-brand-600 dark:text-brand-400" />
                {file ? (
                  <div className="mt-2">
                    <p className="break-all text-sm font-medium text-slate-800 dark:text-slate-100">{file.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatBytes(file.size)} · {DOCUMENT_MIME_LABELS[detectMime(file) ?? 'application/pdf']}
                    </p>
                    <Button
                      size="small"
                      className="mt-2"
                      onClick={(e) => {
                        e.stopPropagation();
                        pickFile(null);
                      }}
                    >
                      Quitar archivo
                    </Button>
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                    Arrastra un archivo aquí o <span className="font-medium text-brand-700 dark:text-brand-400">haz clic para buscar</span>
                    <span className="mt-1 block text-xs text-slate-500">PDF, JPEG, PNG o WebP · máx. 15 MB</span>
                  </p>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPT_ATTR}
                  className="hidden"
                  onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                />
              </div>
              {fileError && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{fileError}</p>}
              <p className="mt-2 text-xs text-slate-500">
                Al subir se calcula la huella SHA-256 del archivo y se registra en el expediente para verificar su
                integridad.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:col-span-3">
              <Labeled label="Tipo de documento *">
                <Select
                  className="w-full"
                  value={form.docType}
                  onChange={(value) => setField('docType', value as DocumentType)}
                  options={DOCUMENT_TYPES.map((type) => ({ value: type, label: DOCUMENT_TYPE_LABELS[type] }))}
                />
              </Labeled>
              <Labeled label="Título *">
                <Input
                  value={form.title}
                  maxLength={200}
                  placeholder="Ej. Licencia sanitaria del local"
                  onChange={(e) => setField('title', e.target.value)}
                />
              </Labeled>
              <Labeled label="Número del documento">
                <Input
                  value={form.docNumber}
                  maxLength={100}
                  placeholder="Ej. 2026-0451"
                  onChange={(e) => setField('docNumber', e.target.value)}
                />
              </Labeled>
              <Labeled label="Autoridad emisora">
                <Input
                  value={form.issuingAuthority}
                  maxLength={200}
                  placeholder="Ej. Ministerio de Salud Pública"
                  onChange={(e) => setField('issuingAuthority', e.target.value)}
                />
              </Labeled>
              <Labeled label="Fecha de emisión">
                <input
                  type="date"
                  className={INPUT_CLASS}
                  value={form.issueDate}
                  onChange={(e) => setField('issueDate', e.target.value)}
                />
              </Labeled>
              <Labeled label="Fecha de vencimiento" hint="Déjala vacía si el documento no vence.">
                <input
                  type="date"
                  className={INPUT_CLASS}
                  value={form.expiryDate}
                  onChange={(e) => setField('expiryDate', e.target.value)}
                />
              </Labeled>
              <Labeled label="Visibilidad" className="sm:col-span-2">
                <Select
                  className="w-full"
                  value={form.visibility}
                  onChange={(value) => setField('visibility', value as DocumentVisibility)}
                  options={DOCUMENT_VISIBILITIES.map((visibility) => ({
                    value: visibility,
                    label: DOCUMENT_VISIBILITY_LABELS[visibility],
                  }))}
                />
              </Labeled>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button type="primary" htmlType="submit" icon={<CloudUploadOutlined />} loading={uploading}>
              {uploading ? 'Subiendo y registrando…' : 'Subir documento'}
            </Button>
            {(file || form.title || form.docNumber) && !uploading && (
              <Button onClick={resetUpload}>Limpiar</Button>
            )}
          </div>
        </form>
      </Card>

      <Card
        title="Expediente de documentos"
        subtitle={`${filtered.length} documento${filtered.length === 1 ? '' : 's'}${
          filtered.length !== documents.length ? ` de ${documents.length}` : ''
        }`}
        actions={
          <>
            <Input.Search
              allowClear
              className="w-52"
              placeholder="Buscar por título, número…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select
              className="w-44"
              value={docTypeFilter}
              onChange={(value) => setDocTypeFilter(value)}
              options={[
                { value: '', label: 'Todos los tipos' },
                ...DOCUMENT_TYPES.map((type) => ({ value: type, label: DOCUMENT_TYPE_LABELS[type] })),
              ]}
            />
            <Select
              className="w-44"
              value={expiryFilter}
              onChange={(value) => setExpiryFilter(value)}
              options={[
                { value: '', label: 'Cualquier vencimiento' },
                { value: 'expired', label: 'Vencidos' },
                { value: 'due_soon', label: 'Por vencer (30 días)' },
              ]}
            />
          </>
        }
      >
        {loading && documents.length === 0 ? (
          <Loading />
        ) : filtered.length === 0 ? (
          <EmptyState
            message={
              documents.length === 0
                ? 'Todavía no has subido documentos para este negocio.'
                : 'No hay documentos que coincidan con los filtros.'
            }
          />
        ) : (
          <Table<BusinessDocument>
            rowKey="id"
            size="middle"
            columns={columns}
            dataSource={filtered}
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            scroll={{ x: 980 }}
          />
        )}
      </Card>

      <Modal
        title={`Vínculos de "${linksDoc?.title ?? 'documento'}"`}
        open={Boolean(linksDoc)}
        onCancel={closeLinks}
        footer={
          <Button onClick={closeLinks}>Cerrar</Button>
        }
        width={640}
        destroyOnHidden
      >
        {linksError && <Alert kind="error">{linksError}</Alert>}
        <p className="mb-3 text-sm text-slate-500">
          Vincula el documento con fichas de costos, registros de precio u obligaciones tributarias para que aparezca
          en el expediente de inspección.
        </p>
        <div className="mb-4 flex flex-col gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700 sm:flex-row sm:items-end">
          <Labeled label="Tipo de registro" className="sm:w-48">
            <Select
              className="w-full"
              value={linkType}
              onChange={(value) => {
                setLinkType(value as DocumentLinkEntityType);
                setLinkEntityId(undefined);
              }}
              options={DOCUMENT_LINK_ENTITY_TYPES.map((type) => ({
                value: type,
                label: DOCUMENT_LINK_ENTITY_LABELS[type],
              }))}
            />
          </Labeled>
          <Labeled label="Registro" className="flex-1">
            <Select
              className="w-full"
              showSearch
              optionFilterProp="label"
              loading={targetsLoading}
              value={linkEntityId}
              placeholder={targetsLoading ? 'Cargando registros…' : 'Selecciona un registro'}
              onChange={(value) => setLinkEntityId(value as string)}
              options={linkOptions}
              notFoundContent={targetsLoading ? 'Cargando…' : 'No hay registros disponibles'}
            />
          </Labeled>
          <Button type="primary" icon={<LinkOutlined />} loading={linkBusy} disabled={!linkEntityId} onClick={() => void addLink()}>
            Vincular
          </Button>
        </div>
        {linksLoading ? (
          <Loading />
        ) : links.length === 0 ? (
          <p className="text-sm text-slate-500">Este documento no tiene vínculos todavía.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-700">
            {links.map((link) => (
              <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="text-sm">
                  <Tag>{DOCUMENT_LINK_ENTITY_LABELS[link.entityType] ?? link.entityType}</Tag>
                  <span className="text-slate-700 dark:text-slate-200">
                    {link.name ?? link.label ?? link.entityId}
                  </span>
                </div>
                <Button size="small" danger icon={<DeleteOutlined />} loading={linkBusy} onClick={() => void removeLink(link)}>
                  Quitar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      <Modal
        title="Editar documento"
        open={Boolean(editing && editForm)}
        onCancel={() => {
          setEditing(null);
          setEditForm(null);
          setEditError(null);
        }}
        onOk={() => void saveEdit()}
        confirmLoading={savingEdit}
        okText="Guardar cambios"
        cancelText="Cancelar"
        width={620}
        destroyOnHidden
      >
        {editError && <Alert kind="error">{editError}</Alert>}
        {editForm && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Labeled label="Tipo de documento *">
              <Select
                className="w-full"
                value={editForm.docType}
                onChange={(value) => setEditForm({ ...editForm, docType: value as DocumentType })}
                options={DOCUMENT_TYPES.map((type) => ({ value: type, label: DOCUMENT_TYPE_LABELS[type] }))}
              />
            </Labeled>
            <Labeled label="Título *">
              <Input
                value={editForm.title}
                maxLength={200}
                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
              />
            </Labeled>
            <Labeled label="Número del documento">
              <Input
                value={editForm.docNumber}
                maxLength={100}
                onChange={(e) => setEditForm({ ...editForm, docNumber: e.target.value })}
              />
            </Labeled>
            <Labeled label="Autoridad emisora">
              <Input
                value={editForm.issuingAuthority}
                maxLength={200}
                onChange={(e) => setEditForm({ ...editForm, issuingAuthority: e.target.value })}
              />
            </Labeled>
            <Labeled label="Fecha de emisión">
              <input
                type="date"
                className={INPUT_CLASS}
                value={editForm.issueDate}
                onChange={(e) => setEditForm({ ...editForm, issueDate: e.target.value })}
              />
            </Labeled>
            <Labeled label="Fecha de vencimiento">
              <input
                type="date"
                className={INPUT_CLASS}
                value={editForm.expiryDate}
                onChange={(e) => setEditForm({ ...editForm, expiryDate: e.target.value })}
              />
            </Labeled>
            <Labeled label="Visibilidad" className="sm:col-span-2">
              <Select
                className="w-full"
                value={editForm.visibility}
                onChange={(value) => setEditForm({ ...editForm, visibility: value as DocumentVisibility })}
                options={DOCUMENT_VISIBILITIES.map((visibility) => ({
                  value: visibility,
                  label: DOCUMENT_VISIBILITY_LABELS[visibility],
                }))}
              />
            </Labeled>
            {editing && (
              <p className="text-xs text-slate-500 sm:col-span-2">
                Archivo: {editing.fileName} · SHA-256 {editing.checksum.slice(0, 12)}… · el archivo no se modifica al
                editar los metadatos.
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

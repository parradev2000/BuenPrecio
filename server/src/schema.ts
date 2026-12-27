import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('role', ['consumidor', 'productor', 'administrador']);
export const userStatusEnum = pgEnum('user_status', ['active', 'suspended']);
export const applicationStatusEnum = pgEnum('application_status', ['pending', 'approved', 'rejected']);
export const categoryKindEnum = pgEnum('category_kind', ['negocio', 'item']);
export const itemTypeEnum = pgEnum('item_type', ['producto', 'servicio']);
export const itemUnitEnum = pgEnum('item_unit', ['unidad', 'kg', 'litro', 'paquete']);

// Módulo de costos, precios, tributos y documentos
export const costSheetStatusEnum = pgEnum('cost_sheet_status', ['draft', 'active', 'archived']);
export const costItemTypeEnum = pgEnum('cost_item_type', [
  'material',
  'packaging',
  'labor_direct',
  'overhead',
  'distribution_sales',
  'tax_contribution',
  'other',
]);
export const currencyCodeEnum = pgEnum('currency_code', ['CUP', 'USD', 'MLC', 'EUR']);
export const priceMarginTypeEnum = pgEnum('price_margin_type', ['commercial', 'utility', 'regulated']);
export const priceRecordStatusEnum = pgEnum('price_record_status', ['draft', 'active', 'superseded']);
export const taxObligationStatusEnum = pgEnum('tax_obligation_status', ['pending', 'paid']);
export const documentTypeEnum = pgEnum('document_type', [
  'license',
  'sanitary',
  'patent',
  'tax',
  'contract',
  'invoice',
  'cost_backup',
  'other',
]);
export const documentVisibilityEnum = pgEnum('document_visibility', ['private', 'admin', 'public_badge']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash'),
  role: roleEnum('role').notNull().default('consumidor'),
  status: userStatusEnum('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const producerApplications = pgTable(
  'producer_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: applicationStatusEnum('status').notNull().default('pending'),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('producer_applications_user_unique').on(table.userId)],
);

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    kind: categoryKindEnum('kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('categories_kind_name_unique').on(table.kind, table.name)],
);

export const productCategories = pgTable(
  'product_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('product_categories_name_unique').on(table.name)],
);

export const businesses = pgTable(
  'businesses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    categoryId: uuid('category_id').references(() => categories.id),
    address: text('address'),
    phone: text('phone'),
    email: text('email'),
    latitude: numeric('latitude', { precision: 10, scale: 7, mode: 'number' }),
    longitude: numeric('longitude', { precision: 10, scale: 7, mode: 'number' }),
    photoUrl: text('photo_url'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('businesses_owner_idx').on(table.ownerId)],
);

export const businessPhones = pgTable(
  'business_phones',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    position: integer('position').notNull().default(0),
  },
  (table) => [index('business_phones_business_idx').on(table.businessId)],
);

export const businessItems = pgTable(
  'business_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    type: itemTypeEnum('type').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    price: numeric('price', { precision: 12, scale: 2, mode: 'number' }).notNull(),
    unit: itemUnitEnum('unit'),
    photoUrl: text('photo_url'),
    categoryId: uuid('category_id').references(() => productCategories.id),
    available: boolean('available').notNull().default(true),
    /// Producto con precio regulado: el margen no puede superar el 30 % (Resolución 225).
    regulated: boolean('regulated').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('business_items_business_idx').on(table.businessId)],
);

// ---------------------------------------------------------------------------
// Costos, formación de precios, tributos y documentos del negocio
// ---------------------------------------------------------------------------

export const costSheets = pgTable(
  'cost_sheets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id').references(() => businessItems.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    lineageId: uuid('lineage_id').notNull(),
    version: integer('version').notNull().default(1),
    status: costSheetStatusEnum('status').notNull().default('draft'),
    outputQuantity: numeric('output_quantity', { precision: 12, scale: 4 }).notNull(),
    totalDirectCost: numeric('total_direct_cost', { precision: 14, scale: 2 }).notNull(),
    totalIndirectCost: numeric('total_indirect_cost', { precision: 14, scale: 2 }).notNull(),
    totalTributes: numeric('total_tributes', { precision: 14, scale: 2 }).notNull(),
    totalCost: numeric('total_cost', { precision: 14, scale: 2 }).notNull(),
    unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
    desiredMarginPct: numeric('desired_margin_pct', { precision: 6, scale: 2 }).notNull(),
    suggestedPrice: numeric('suggested_price', { precision: 12, scale: 2 }).notNull(),
    roundingRule: text('rounding_rule').notNull().default('0.05'),
    calculationDate: date('calculation_date', { mode: 'string' }).notNull(),
    lastReviewDate: date('last_review_date', { mode: 'string' }),
    nextReviewDate: date('next_review_date', { mode: 'string' }).notNull(),
    reviewFrequencyMonths: integer('review_frequency_months').notNull().default(6),
    normativeReference: text('normative_reference'),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('cost_sheets_business_status_idx').on(table.businessId, table.status),
    index('cost_sheets_item_idx').on(table.itemId),
    index('cost_sheets_next_review_idx').on(table.nextReviewDate),
    uniqueIndex('cost_sheets_lineage_version_unique').on(table.lineageId, table.version),
    uniqueIndex('cost_sheets_active_lineage_unique')
      .on(table.lineageId)
      .where(sql.raw("status = 'active'")),
  ],
);

export const costSheetItems = pgTable(
  'cost_sheet_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    costSheetId: uuid('cost_sheet_id')
      .notNull()
      .references(() => costSheets.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    type: costItemTypeEnum('type').notNull(),
    name: text('name').notNull(),
    unitMeasure: text('unit_measure'),
    quantity: numeric('quantity', { precision: 12, scale: 4 }).notNull(),
    wastePct: numeric('waste_pct', { precision: 5, scale: 2 }).notNull().default('0'),
    unitCostOriginal: numeric('unit_cost_original', { precision: 14, scale: 4 }).notNull(),
    currencyOriginal: currencyCodeEnum('currency_original').notNull().default('CUP'),
    exchangeRateSnapshot: numeric('exchange_rate_snapshot', { precision: 16, scale: 6 }).notNull().default('1'),
    exchangeRateSource: text('exchange_rate_source'),
    unitCostCup: numeric('unit_cost_cup', { precision: 16, scale: 6 }).notNull(),
    totalCost: numeric('total_cost', { precision: 14, scale: 2 }).notNull(),
    isTaxOrContribution: boolean('is_tax_or_contribution').notNull().default(false),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }),
    supplierNotes: text('supplier_notes'),
  },
  (table) => [index('cost_sheet_items_sheet_idx').on(table.costSheetId)],
);

export const priceFormationRecords = pgTable(
  'price_formation_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id').references(() => businessItems.id, { onDelete: 'set null' }),
    costSheetId: uuid('cost_sheet_id')
      .notNull()
      .references(() => costSheets.id, { onDelete: 'restrict' }),
    baseCost: numeric('base_cost', { precision: 14, scale: 4 }).notNull(),
    marginPct: numeric('margin_pct', { precision: 6, scale: 2 }).notNull(),
    marginType: priceMarginTypeEnum('margin_type').notNull(),
    taxesPct: numeric('taxes_pct', { precision: 5, scale: 2 }).notNull().default('0'),
    finalPrice: numeric('final_price', { precision: 12, scale: 2 }).notNull(),
    roundingRule: text('rounding_rule').notNull().default('0.05'),
    normativeBasis: text('normative_basis').notNull(),
    exchangeRateSnapshot: numeric('exchange_rate_snapshot', { precision: 16, scale: 6 }),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    effectiveTo: date('effective_to', { mode: 'string' }),
    status: priceRecordStatusEnum('status').notNull().default('active'),
    justification: text('justification'),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    appliedPrice: numeric('applied_price', { precision: 12, scale: 2 }),
    previousCatalogPrice: numeric('previous_catalog_price', { precision: 12, scale: 2 }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('price_records_business_item_status_idx').on(table.businessId, table.itemId, table.status),
    index('price_records_cost_sheet_idx').on(table.costSheetId),
  ],
);

export const taxObligations = pgTable(
  'tax_obligations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    costSheetId: uuid('cost_sheet_id').references(() => costSheets.id, { onDelete: 'set null' }),
    taxType: text('tax_type').notNull(),
    period: text('period').notNull(),
    dueDate: date('due_date', { mode: 'string' }),
    baseAmount: numeric('base_amount', { precision: 14, scale: 2 }).notNull(),
    ratePct: numeric('rate_pct', { precision: 5, scale: 2 }).notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    status: taxObligationStatusEnum('status').notNull().default('pending'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('tax_obligations_business_type_period_unique').on(table.businessId, table.taxType, table.period),
    index('tax_obligations_business_status_idx').on(table.businessId, table.status),
  ],
);

export const businessDocuments = pgTable(
  'business_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    docType: documentTypeEnum('doc_type').notNull(),
    title: text('title').notNull(),
    docNumber: text('doc_number'),
    issuingAuthority: text('issuing_authority'),
    issueDate: date('issue_date', { mode: 'string' }),
    expiryDate: date('expiry_date', { mode: 'string' }),
    fileKey: text('file_key').notNull(),
    fileName: text('file_name').notNull(),
    fileSize: integer('file_size').notNull(),
    mimeType: text('mime_type').notNull(),
    checksum: text('checksum').notNull(),
    visibility: documentVisibilityEnum('visibility').notNull().default('private'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('business_documents_business_type_idx').on(table.businessId, table.docType),
    index('business_documents_expiry_idx').on(table.expiryDate),
  ],
);

export const businessDocumentLinks = pgTable(
  'business_document_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => businessDocuments.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('business_document_links_unique').on(table.documentId, table.entityType, table.entityId),
    index('business_document_links_entity_idx').on(table.entityType, table.entityId),
    index('business_document_links_business_idx').on(table.businessId),
  ],
);

export const exchangeRates = pgTable(
  'exchange_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: text('source').notNull(),
    currency: currencyCodeEnum('currency').notNull(),
    rateCup: numeric('rate_cup', { precision: 16, scale: 6 }).notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
    rawPayload: jsonb('raw_payload'),
  },
  (table) => [index('exchange_rates_currency_fetched_idx').on(table.currency, table.fetchedAt)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').references(() => businesses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    action: text('action').notNull(),
    payload: jsonb('payload'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_business_created_idx').on(table.businessId, table.createdAt),
    index('audit_logs_entity_idx').on(table.entityType, table.entityId),
  ],
);

// Fecha futura: reportes de "avisar un mejor precio"
export const priceReports = pgTable(
  'price_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => businessItems.id, { onDelete: 'cascade' }),
    reportedBy: uuid('reported_by').references(() => users.id),
    price: numeric('price', { precision: 12, scale: 2, mode: 'number' }).notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('price_reports_item_idx').on(table.itemId)],
);

export const usersRelations = relations(users, ({ many }) => ({
  applications: many(producerApplications),
  businesses: many(businesses),
  refreshTokens: many(refreshTokens),
}));

export const producerApplicationsRelations = relations(producerApplications, ({ one }) => ({
  user: one(users, { fields: [producerApplications.userId], references: [users.id] }),
  reviewer: one(users, { fields: [producerApplications.reviewedBy], references: [users.id] }),
}));

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('refresh_tokens_hash_idx').on(table.tokenHash)],
);

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  user: one(users, { fields: [refreshTokens.userId], references: [users.id] }),
}));

export const passwordResets = pgTable(
  'password_resets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('password_resets_hash_idx').on(table.tokenHash)],
);

export const passwordResetsRelations = relations(passwordResets, ({ one }) => ({
  user: one(users, { fields: [passwordResets.userId], references: [users.id] }),
}));

export const businessesRelations = relations(businesses, ({ one, many }) => ({
  owner: one(users, { fields: [businesses.ownerId], references: [users.id] }),
  category: one(categories, { fields: [businesses.categoryId], references: [categories.id] }),
  items: many(businessItems),
  phones: many(businessPhones),
}));

export const businessPhonesRelations = relations(businessPhones, ({ one }) => ({
  business: one(businesses, { fields: [businessPhones.businessId], references: [businesses.id] }),
}));

export const businessItemsRelations = relations(businessItems, ({ one, many }) => ({
  business: one(businesses, { fields: [businessItems.businessId], references: [businesses.id] }),
  category: one(productCategories, { fields: [businessItems.categoryId], references: [productCategories.id] }),
  reports: many(priceReports),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  businesses: many(businesses),
  items: many(businessItems),
}));

export const productCategoriesRelations = relations(productCategories, ({ many }) => ({
  items: many(businessItems),
}));

export const priceReportsRelations = relations(priceReports, ({ one }) => ({
  item: one(businessItems, { fields: [priceReports.itemId], references: [businessItems.id] }),
  reporter: one(users, { fields: [priceReports.reportedBy], references: [users.id] }),
}));

export const costSheetsRelations = relations(costSheets, ({ one, many }) => ({
  business: one(businesses, { fields: [costSheets.businessId], references: [businesses.id] }),
  item: one(businessItems, { fields: [costSheets.itemId], references: [businessItems.id] }),
  items: many(costSheetItems),
  priceRecords: many(priceFormationRecords),
}));

export const costSheetItemsRelations = relations(costSheetItems, ({ one }) => ({
  costSheet: one(costSheets, { fields: [costSheetItems.costSheetId], references: [costSheets.id] }),
}));

export const priceFormationRecordsRelations = relations(priceFormationRecords, ({ one }) => ({
  business: one(businesses, { fields: [priceFormationRecords.businessId], references: [businesses.id] }),
  item: one(businessItems, { fields: [priceFormationRecords.itemId], references: [businessItems.id] }),
  costSheet: one(costSheets, { fields: [priceFormationRecords.costSheetId], references: [costSheets.id] }),
}));

export const taxObligationsRelations = relations(taxObligations, ({ one }) => ({
  business: one(businesses, { fields: [taxObligations.businessId], references: [businesses.id] }),
  costSheet: one(costSheets, { fields: [taxObligations.costSheetId], references: [costSheets.id] }),
}));

export const businessDocumentsRelations = relations(businessDocuments, ({ one, many }) => ({
  business: one(businesses, { fields: [businessDocuments.businessId], references: [businesses.id] }),
  links: many(businessDocumentLinks),
}));

export const businessDocumentLinksRelations = relations(businessDocumentLinks, ({ one }) => ({
  document: one(businessDocuments, {
    fields: [businessDocumentLinks.documentId],
    references: [businessDocuments.id],
  }),
  business: one(businesses, { fields: [businessDocumentLinks.businessId], references: [businesses.id] }),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type ProducerApplication = typeof producerApplications.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type ProductCategory = typeof productCategories.$inferSelect;
export type Business = typeof businesses.$inferSelect;
export type NewBusiness = typeof businesses.$inferInsert;
export type BusinessPhone = typeof businessPhones.$inferSelect;
export type NewBusinessPhone = typeof businessPhones.$inferInsert;
export type BusinessItem = typeof businessItems.$inferSelect;
export type NewBusinessItem = typeof businessItems.$inferInsert;
export type RefreshToken = typeof refreshTokens.$inferSelect;
export type CostSheet = typeof costSheets.$inferSelect;
export type NewCostSheet = typeof costSheets.$inferInsert;
export type CostSheetItem = typeof costSheetItems.$inferSelect;
export type NewCostSheetItem = typeof costSheetItems.$inferInsert;
export type PriceFormationRecord = typeof priceFormationRecords.$inferSelect;
export type NewPriceFormationRecord = typeof priceFormationRecords.$inferInsert;
export type TaxObligation = typeof taxObligations.$inferSelect;
export type NewTaxObligation = typeof taxObligations.$inferInsert;
export type BusinessDocument = typeof businessDocuments.$inferSelect;
export type NewBusinessDocument = typeof businessDocuments.$inferInsert;
export type BusinessDocumentLink = typeof businessDocumentLinks.$inferSelect;
export type NewBusinessDocumentLink = typeof businessDocumentLinks.$inferInsert;
export type ExchangeRateRow = typeof exchangeRates.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type AuditLogAction = typeof auditLogs.$inferInsert;
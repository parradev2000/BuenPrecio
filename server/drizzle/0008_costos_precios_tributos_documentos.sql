CREATE TYPE "public"."cost_item_type" AS ENUM('material', 'packaging', 'labor_direct', 'overhead', 'distribution_sales', 'tax_contribution', 'other');--> statement-breakpoint
CREATE TYPE "public"."cost_sheet_status" AS ENUM('draft', 'active', 'archived');--> statement-breakpoint
CREATE TYPE "public"."currency_code" AS ENUM('CUP', 'USD', 'MLC', 'EUR');--> statement-breakpoint
CREATE TYPE "public"."document_type" AS ENUM('license', 'sanitary', 'patent', 'tax', 'contract', 'invoice', 'cost_backup', 'other');--> statement-breakpoint
CREATE TYPE "public"."document_visibility" AS ENUM('private', 'admin', 'public_badge');--> statement-breakpoint
CREATE TYPE "public"."price_margin_type" AS ENUM('commercial', 'utility', 'regulated');--> statement-breakpoint
CREATE TYPE "public"."price_record_status" AS ENUM('draft', 'active', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."tax_obligation_status" AS ENUM('pending', 'paid');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid,
	"user_id" uuid,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"action" text NOT NULL,
	"payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_document_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"doc_type" "document_type" NOT NULL,
	"title" text NOT NULL,
	"doc_number" text,
	"issuing_authority" text,
	"issue_date" date,
	"expiry_date" date,
	"file_key" text NOT NULL,
	"file_name" text NOT NULL,
	"file_size" integer NOT NULL,
	"mime_type" text NOT NULL,
	"checksum" text NOT NULL,
	"visibility" "document_visibility" DEFAULT 'private' NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cost_sheet_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cost_sheet_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"type" "cost_item_type" NOT NULL,
	"name" text NOT NULL,
	"unit_measure" text,
	"quantity" numeric(12, 4) NOT NULL,
	"waste_pct" numeric(5, 2) DEFAULT '0' NOT NULL,
	"unit_cost_original" numeric(14, 4) NOT NULL,
	"currency_original" "currency_code" DEFAULT 'CUP' NOT NULL,
	"exchange_rate_snapshot" numeric(16, 6) DEFAULT '1' NOT NULL,
	"exchange_rate_source" text,
	"unit_cost_cup" numeric(16, 6) NOT NULL,
	"total_cost" numeric(14, 2) NOT NULL,
	"is_tax_or_contribution" boolean DEFAULT false NOT NULL,
	"tax_rate" numeric(5, 2),
	"supplier_notes" text
);
--> statement-breakpoint
CREATE TABLE "cost_sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"item_id" uuid,
	"name" text NOT NULL,
	"lineage_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"status" "cost_sheet_status" DEFAULT 'draft' NOT NULL,
	"output_quantity" numeric(12, 4) NOT NULL,
	"total_direct_cost" numeric(14, 2) NOT NULL,
	"total_indirect_cost" numeric(14, 2) NOT NULL,
	"total_tributes" numeric(14, 2) NOT NULL,
	"total_cost" numeric(14, 2) NOT NULL,
	"unit_cost" numeric(14, 4) NOT NULL,
	"desired_margin_pct" numeric(6, 2) NOT NULL,
	"suggested_price" numeric(12, 2) NOT NULL,
	"rounding_rule" text DEFAULT '0.05' NOT NULL,
	"calculation_date" date NOT NULL,
	"last_review_date" date,
	"next_review_date" date NOT NULL,
	"review_frequency_months" integer DEFAULT 6 NOT NULL,
	"normative_reference" text,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exchange_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"currency" "currency_code" NOT NULL,
	"rate_cup" numeric(16, 6) NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"raw_payload" jsonb
);
--> statement-breakpoint
CREATE TABLE "price_formation_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"item_id" uuid,
	"cost_sheet_id" uuid NOT NULL,
	"base_cost" numeric(14, 4) NOT NULL,
	"margin_pct" numeric(6, 2) NOT NULL,
	"margin_type" "price_margin_type" NOT NULL,
	"taxes_pct" numeric(5, 2) DEFAULT '0' NOT NULL,
	"final_price" numeric(12, 2) NOT NULL,
	"rounding_rule" text DEFAULT '0.05' NOT NULL,
	"normative_basis" text NOT NULL,
	"exchange_rate_snapshot" numeric(16, 6),
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" "price_record_status" DEFAULT 'active' NOT NULL,
	"justification" text,
	"applied_at" timestamp with time zone,
	"applied_price" numeric(12, 2),
	"previous_catalog_price" numeric(12, 2),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tax_obligations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"cost_sheet_id" uuid,
	"tax_type" text NOT NULL,
	"period" text NOT NULL,
	"due_date" date,
	"base_amount" numeric(14, 2) NOT NULL,
	"rate_pct" numeric(5, 2) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"status" "tax_obligation_status" DEFAULT 'pending' NOT NULL,
	"paid_at" timestamp with time zone,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_items" ADD COLUMN "regulated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_document_links" ADD CONSTRAINT "business_document_links_document_id_business_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."business_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_document_links" ADD CONSTRAINT "business_document_links_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_documents" ADD CONSTRAINT "business_documents_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_documents" ADD CONSTRAINT "business_documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_sheet_items" ADD CONSTRAINT "cost_sheet_items_cost_sheet_id_cost_sheets_id_fk" FOREIGN KEY ("cost_sheet_id") REFERENCES "public"."cost_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_sheets" ADD CONSTRAINT "cost_sheets_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_sheets" ADD CONSTRAINT "cost_sheets_item_id_business_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."business_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_sheets" ADD CONSTRAINT "cost_sheets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_formation_records" ADD CONSTRAINT "price_formation_records_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_formation_records" ADD CONSTRAINT "price_formation_records_item_id_business_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."business_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_formation_records" ADD CONSTRAINT "price_formation_records_cost_sheet_id_cost_sheets_id_fk" FOREIGN KEY ("cost_sheet_id") REFERENCES "public"."cost_sheets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_formation_records" ADD CONSTRAINT "price_formation_records_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_obligations" ADD CONSTRAINT "tax_obligations_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_obligations" ADD CONSTRAINT "tax_obligations_cost_sheet_id_cost_sheets_id_fk" FOREIGN KEY ("cost_sheet_id") REFERENCES "public"."cost_sheets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_obligations" ADD CONSTRAINT "tax_obligations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_business_created_idx" ON "audit_logs" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "business_document_links_unique" ON "business_document_links" USING btree ("document_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "business_document_links_entity_idx" ON "business_document_links" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "business_document_links_business_idx" ON "business_document_links" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "business_documents_business_type_idx" ON "business_documents" USING btree ("business_id","doc_type");--> statement-breakpoint
CREATE INDEX "business_documents_expiry_idx" ON "business_documents" USING btree ("expiry_date");--> statement-breakpoint
CREATE INDEX "cost_sheet_items_sheet_idx" ON "cost_sheet_items" USING btree ("cost_sheet_id");--> statement-breakpoint
CREATE INDEX "cost_sheets_business_status_idx" ON "cost_sheets" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "cost_sheets_item_idx" ON "cost_sheets" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "cost_sheets_next_review_idx" ON "cost_sheets" USING btree ("next_review_date");--> statement-breakpoint
CREATE UNIQUE INDEX "cost_sheets_lineage_version_unique" ON "cost_sheets" USING btree ("lineage_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "cost_sheets_active_lineage_unique" ON "cost_sheets" USING btree ("lineage_id") WHERE status = 'active';--> statement-breakpoint
CREATE INDEX "exchange_rates_currency_fetched_idx" ON "exchange_rates" USING btree ("currency","fetched_at");--> statement-breakpoint
CREATE INDEX "price_records_business_item_status_idx" ON "price_formation_records" USING btree ("business_id","item_id","status");--> statement-breakpoint
CREATE INDEX "price_records_cost_sheet_idx" ON "price_formation_records" USING btree ("cost_sheet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tax_obligations_business_type_period_unique" ON "tax_obligations" USING btree ("business_id","tax_type","period");--> statement-breakpoint
CREATE INDEX "tax_obligations_business_status_idx" ON "tax_obligations" USING btree ("business_id","status");
import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1787691314788 implements MigrationInterface {
  name = 'InitialSchema1787691314788';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Requerido por los defaults uuid_generate_v4() de las columnas `id`
    // que genera TypeORM — Postgres no la trae activada por defecto.
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "username" character varying NOT NULL, "password_hash" character varying NOT NULL, "role_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "active" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_fe0bb3f6520ee0469504521e710" UNIQUE ("username"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "roles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" text, CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cash_registers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_c1cc711056395d079d8f041ce34" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."cash_shift_status" AS ENUM('OPEN', 'CLOSED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "cash_shifts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cash_register_id" uuid NOT NULL, "user_id" uuid NOT NULL, "opening_amount" numeric(12,2) NOT NULL, "closing_amount" numeric(12,2), "expected_amount" numeric(12,2), "discrepancy_reason" text, "status" "public"."cash_shift_status" NOT NULL, "opened_at" TIMESTAMP NOT NULL DEFAULT now(), "closed_at" TIMESTAMP, CONSTRAINT "PK_3040bddb5b101defd8eb23d3a8c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "clients" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "document_id" character varying, "name" character varying NOT NULL, "type" character varying NOT NULL, "contact_info" jsonb, "phone" character varying, "credit_limit" numeric(12,2), CONSTRAINT "PK_f1ab7cf3a5714dbc6bb4e1c28a4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sale_payment_method" AS ENUM('CASH', 'CARD', 'TRANSFER', 'CREDIT', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."sale_status" AS ENUM('COMPLETED', 'CANCELLED', 'PENDING')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sales" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "client_id" uuid, "user_id" uuid NOT NULL, "cash_shift_id" uuid NOT NULL, "payment_method" "public"."sale_payment_method" NOT NULL, "amount_tendered" numeric(12,2), "discount_authorized_by" uuid, "total_amount" numeric(12,2) NOT NULL, "status" "public"."sale_status" NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_4f0bc990ae81dba46da680895ea" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."cash_movement_type" AS ENUM('IN', 'OUT')`,
    );
    await queryRunner.query(
      `CREATE TABLE "cash_movements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "cash_shift_id" uuid NOT NULL, "type" "public"."cash_movement_type" NOT NULL, "amount" numeric(12,2) NOT NULL, "reason" text NOT NULL, "user_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_25faead19e1ff74153a01604d37" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "staff" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "specialty" character varying, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_e4ee98bb552756c180aec1e854a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."appointment_project_status" AS ENUM('IN_PROGRESS', 'COMPLETED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "appointment_projects" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "client_id" uuid NOT NULL, "staff_id" uuid NOT NULL, "title" character varying NOT NULL, "total_quoted_price" numeric(12,2), "status" "public"."appointment_project_status" NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_5aff3e20a4f237aa6f241444b6e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "services" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" text, "default_duration_minutes" integer NOT NULL, "default_price" numeric(12,2), "requires_deposit" boolean NOT NULL DEFAULT false, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_ba2d347a3168a296416c6c5ccb2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."appointment_status" AS ENUM('SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."appointment_source" AS ENUM('STAFF', 'PUBLIC_BOOKING')`,
    );
    await queryRunner.query(
      `CREATE TABLE "appointments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "client_id" uuid NOT NULL, "staff_id" uuid NOT NULL, "service_id" uuid NOT NULL, "project_id" uuid, "scheduled_start" TIMESTAMP NOT NULL, "scheduled_end" TIMESTAMP NOT NULL, "price_quoted" numeric(12,2), "status" "public"."appointment_status" NOT NULL, "source" "public"."appointment_source" NOT NULL DEFAULT 'STAFF', "sale_id" uuid, "notes" text, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_4a437a9a27e948726b8bb3e36ad" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_gateway" AS ENUM('TRANSBANK_WEBPAY', 'MERCADO_PAGO')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_transaction_reference_type" AS ENUM('APPOINTMENT_DEPOSIT', 'SALE')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_transaction_status" AS ENUM('INITIATED', 'AUTHORIZED', 'FAILED', 'REVERSED', 'REFUNDED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "payment_transactions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "gateway" "public"."payment_gateway" NOT NULL, "reference_type" "public"."payment_transaction_reference_type" NOT NULL, "reference_id" character varying NOT NULL, "buy_order" character varying NOT NULL, "session_id" character varying, "external_token" character varying, "amount" numeric(12,2) NOT NULL, "status" "public"."payment_transaction_status" NOT NULL, "authorization_code" character varying, "card_last_digits" character varying, "raw_response" jsonb, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_2a88a9534bd7b3ccc57cb15deb5" UNIQUE ("buy_order"), CONSTRAINT "PK_d32b3c6b0d2c1d22604cbcc8c49" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."payment_method" AS ENUM('CASH', 'CARD', 'TRANSFER', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."appointment_deposit_status" AS ENUM('HELD', 'APPLIED', 'FORFEITED', 'REFUNDED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "appointment_deposits" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "appointment_id" uuid, "project_id" uuid, "amount" numeric(12,2) NOT NULL, "payment_method" "public"."payment_method" NOT NULL, "cash_movement_id" uuid, "payment_transaction_id" uuid, "status" "public"."appointment_deposit_status" NOT NULL, "resolution_cash_movement_id" uuid, "user_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_58db1592c4b6d5e03c5e6867c35" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "categories" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "description" text, CONSTRAINT "PK_24dbc6126a28ff948da33e97d3b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."product_unit_type" AS ENUM('UNIT', 'KG', 'LITER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."product_sale_mode" AS ENUM('BARCODE', 'QUICK_ACCESS')`,
    );
    await queryRunner.query(
      `CREATE TABLE "products" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "sku" character varying, "barcode" character varying, "name" character varying NOT NULL, "description" text, "category_id" uuid NOT NULL, "price" numeric(12,2) NOT NULL, "unit_type" "public"."product_unit_type" NOT NULL, "sale_mode" "public"."product_sale_mode" NOT NULL, "quick_access_alias" character varying, "min_stock_threshold" numeric(12,3), "expiration_tracked" boolean NOT NULL DEFAULT false, "average_cost" numeric(12,2) NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_c44ac33a05b144dd0d9ddcf9327" UNIQUE ("sku"), CONSTRAINT "PK_0806c755e0aca124e67c0cf6d7d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "sale_details" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "sale_id" uuid NOT NULL, "product_id" uuid, "service_id" uuid, "quantity" numeric(12,3) NOT NULL, "unit_price" numeric(12,2) NOT NULL, "discount_amount" numeric(12,2) NOT NULL DEFAULT '0', "subtotal" numeric(12,2) NOT NULL, CONSTRAINT "PK_a8e8b6d243f38e3587378d401f5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."refund_method" AS ENUM('CASH', 'CARD', 'TRANSFER', 'CREDIT_ADJUSTMENT', 'OTHER')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sale_returns" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "sale_id" uuid NOT NULL, "cash_shift_id" uuid NOT NULL, "user_id" uuid NOT NULL, "reason" text, "refund_method" "public"."refund_method" NOT NULL, "total_refund_amount" numeric(12,2) NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_0dacb97f81ef1ca47f61409f844" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "suppliers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "document_id" character varying NOT NULL, "contact_info" jsonb, "is_active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_b70ac51766a9e3144f778cfe81e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."purchase_order_status" AS ENUM('PENDING', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "purchase_orders" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "supplier_id" uuid NOT NULL, "user_id" uuid NOT NULL, "status" "public"."purchase_order_status" NOT NULL, "total_amount" numeric(12,2) NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_05148947415204a897e8beb2553" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "purchase_receipts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "purchase_order_id" uuid, "user_id" uuid NOT NULL, "invoice_number" character varying, "notes" text, "received_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_e98baf4459530343eebf88fdbdf" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."supplier_account_movement_type" AS ENUM('CHARGE', 'PAYMENT')`,
    );
    // "payment_method" ya se creó arriba (compartido con appointment_deposits) — no se repite.
    await queryRunner.query(
      `CREATE TABLE "supplier_account_movements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "supplier_id" uuid NOT NULL, "type" "public"."supplier_account_movement_type" NOT NULL, "amount" numeric(12,2) NOT NULL, "purchase_receipt_id" uuid, "payment_method" "public"."payment_method", "cash_movement_id" uuid, "user_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_504b42956a77803d76f31fb423e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "purchase_order_details" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "purchase_order_id" uuid NOT NULL, "product_id" uuid NOT NULL, "quantity" numeric(12,3) NOT NULL, "unit_cost" numeric(12,2) NOT NULL, "subtotal" numeric(12,2) NOT NULL, CONSTRAINT "PK_746976383d1137c9c546206b16e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "purchase_receipt_details" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "purchase_receipt_id" uuid NOT NULL, "purchase_order_detail_id" uuid, "product_id" uuid NOT NULL, "quantity_received" numeric(12,3) NOT NULL, "unit_cost" numeric(12,2) NOT NULL, "expiration_date" date, CONSTRAINT "PK_f0c94245897cf6a8d0d672215cc" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "stock_adjustments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "quantity_delta" numeric(12,3) NOT NULL, "reason" text NOT NULL, "user_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_7dc03d92f242dd489d33b80d063" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "sale_return_details" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "sale_return_id" uuid NOT NULL, "sale_detail_id" uuid NOT NULL, "quantity_returned" numeric(12,3) NOT NULL, "restocked" boolean NOT NULL, "refund_amount" numeric(12,2) NOT NULL, CONSTRAINT "PK_89986af1bea5293bc1b52692dd8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."client_credit_movement_type" AS ENUM('CHARGE', 'PAYMENT')`,
    );
    // "payment_method" ya se creó arriba (compartido con appointment_deposits) — no se repite.
    await queryRunner.query(
      `CREATE TABLE "client_credit_movements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "client_id" uuid NOT NULL, "type" "public"."client_credit_movement_type" NOT NULL, "amount" numeric(12,2) NOT NULL, "sale_id" uuid, "sale_return_id" uuid, "payment_method" "public"."payment_method", "cash_movement_id" uuid, "user_id" uuid NOT NULL, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_4a9d7ab1015a989c7f1e0e206b7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "business_profile" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "business_name" character varying NOT NULL, "legal_name" character varying, "tax_id" character varying, "logo_path" character varying, "primary_color" character varying, "secondary_color" character varying, "address" text, "phone" character varying, "email" character varying, "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_e71e197c467c1ec2c45a1652110" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "business_modules" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "module_key" character varying NOT NULL, "enabled" boolean NOT NULL DEFAULT false, "settings" jsonb, CONSTRAINT "UQ_029467b65f322e8de4b3a37ff9f" UNIQUE ("module_key"), CONSTRAINT "PK_0db33ec28a94ac0a837981c6876" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."audit_action" AS ENUM('INSERT', 'UPDATE', 'DELETE')`,
    );
    await queryRunner.query(
      `CREATE TABLE "audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "table_name" character varying NOT NULL, "record_id" character varying NOT NULL, "action" "public"."audit_action" NOT NULL, "old_data" jsonb, "new_data" jsonb, "user_id" uuid, "timestamp" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "staff_schedules" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "staff_id" uuid NOT NULL, "day_of_week" smallint NOT NULL, "start_time" TIME NOT NULL, "end_time" TIME NOT NULL, CONSTRAINT "PK_6484157e0a3264994b8572183ef" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."inventory_transaction_type" AS ENUM('IN', 'OUT', 'ADJ')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."inventory_reference_type" AS ENUM('SALE', 'PURCHASE', 'RETURN', 'ADJUSTMENT', 'ADMIN')`,
    );
    await queryRunner.query(
      `CREATE TABLE "inventory_kardex" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "transaction_type" "public"."inventory_transaction_type" NOT NULL, "reference_type" "public"."inventory_reference_type" NOT NULL, "quantity" numeric(12,3) NOT NULL, "unit_cost" numeric(12,2) NOT NULL, "reference_id" character varying, "created_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_a57dbb50db671ad52cb9a96ddc6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_a2cecd1a3531c0b041e29ba46e1" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_shifts" ADD CONSTRAINT "FK_2b50eabd0a634cd363978665969" FOREIGN KEY ("cash_register_id") REFERENCES "cash_registers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_shifts" ADD CONSTRAINT "FK_e85261b9b6b6266844722e86e5f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" ADD CONSTRAINT "FK_c49d95226945ca3a93584f912ca" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" ADD CONSTRAINT "FK_5f282f3656814ec9ca2675aef6f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" ADD CONSTRAINT "FK_b64368cdd21c66e5e9e299624b3" FOREIGN KEY ("cash_shift_id") REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" ADD CONSTRAINT "FK_877867c3d87e255721ca05ec36c" FOREIGN KEY ("discount_authorized_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_movements" ADD CONSTRAINT "FK_d0601da56263d3985252498c038" FOREIGN KEY ("cash_shift_id") REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_movements" ADD CONSTRAINT "FK_798030be2b2ae79a0b538e98f73" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff" ADD CONSTRAINT "FK_cec9365d9fc3a3409158b645f2e" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_projects" ADD CONSTRAINT "FK_f94606c1c795cbacf8e0abcfb14" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_projects" ADD CONSTRAINT "FK_3e03b1e8ed2037debc754b57716" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" ADD CONSTRAINT "FK_ccc5bbce58ad6bc96faa428b1e4" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" ADD CONSTRAINT "FK_d211f77ba4a4f32903f0fb73a75" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" ADD CONSTRAINT "FK_2a2088e8eaa8f28d8de2bdbb857" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" ADD CONSTRAINT "FK_a03ed0aa5eda27cab8ab7f0fb49" FOREIGN KEY ("project_id") REFERENCES "appointment_projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" ADD CONSTRAINT "FK_269fb6f8ed573d90ecec2ba61db" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" ADD CONSTRAINT "FK_f79e29ab9cdb036fdcca27c25e8" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" ADD CONSTRAINT "FK_de9e8914db23c7ec944786fe6b7" FOREIGN KEY ("project_id") REFERENCES "appointment_projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" ADD CONSTRAINT "FK_4e396b4cda5a63eede6b1995ae0" FOREIGN KEY ("cash_movement_id") REFERENCES "cash_movements"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" ADD CONSTRAINT "FK_6f4fd35b111b64f4bf16dc983a9" FOREIGN KEY ("payment_transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" ADD CONSTRAINT "FK_a60ab3f0e2f264f42ca609670b5" FOREIGN KEY ("resolution_cash_movement_id") REFERENCES "cash_movements"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" ADD CONSTRAINT "FK_bdf2a7de5a1756c2f18022c8867" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" ADD CONSTRAINT "FK_9a5f6868c96e0069e699f33e124" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" ADD CONSTRAINT "FK_245bcd4eb6fe045d6925d9a0a29" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" ADD CONSTRAINT "FK_ff07d1ac574d56390cf66820fae" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" ADD CONSTRAINT "FK_0305fd98e6de3df1e0bbff4d296" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_returns" ADD CONSTRAINT "FK_2b61a5fa8b873de80fd16331667" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_returns" ADD CONSTRAINT "FK_03856506a4e28215404052ea76b" FOREIGN KEY ("cash_shift_id") REFERENCES "cash_shifts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_returns" ADD CONSTRAINT "FK_3358c00266a31f21b91a3e27e06" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_orders" ADD CONSTRAINT "FK_d16a885aa88447ccfd010e739b0" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_orders" ADD CONSTRAINT "FK_c13036093717212c2c6aa111c73" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipts" ADD CONSTRAINT "FK_58c9cb2068e79dab379edf7cade" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipts" ADD CONSTRAINT "FK_3d446f9431e84982f1230b46530" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" ADD CONSTRAINT "FK_04c710ca67820a0140213a79cfb" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" ADD CONSTRAINT "FK_e56a09f13e9928f1bc8d27799de" FOREIGN KEY ("purchase_receipt_id") REFERENCES "purchase_receipts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" ADD CONSTRAINT "FK_f99c74fb0b067062b6d86e89494" FOREIGN KEY ("cash_movement_id") REFERENCES "cash_movements"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" ADD CONSTRAINT "FK_b0a71a9a9e104b961d370140559" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_order_details" ADD CONSTRAINT "FK_08f0d16ed60b199a4973097255d" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_order_details" ADD CONSTRAINT "FK_d3b4369887dd815c0b52023ddca" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipt_details" ADD CONSTRAINT "FK_b2540b3836d6b7a7ef6a004c402" FOREIGN KEY ("purchase_receipt_id") REFERENCES "purchase_receipts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipt_details" ADD CONSTRAINT "FK_7a9c7a7b70c0000ffe156d32274" FOREIGN KEY ("purchase_order_detail_id") REFERENCES "purchase_order_details"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipt_details" ADD CONSTRAINT "FK_fdb28b098eb7e115ee29dc0e49b" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_adjustments" ADD CONSTRAINT "FK_aec247181f0d73ffe0393013a15" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_adjustments" ADD CONSTRAINT "FK_a6e8e9bb147339f4bb77147863b" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_return_details" ADD CONSTRAINT "FK_aaa3d6ac542ad8edf6f27b6dcc6" FOREIGN KEY ("sale_return_id") REFERENCES "sale_returns"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_return_details" ADD CONSTRAINT "FK_d7779bcb516de9803cf5501117d" FOREIGN KEY ("sale_detail_id") REFERENCES "sale_details"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" ADD CONSTRAINT "FK_ea1afe061a882f0163956441ff5" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" ADD CONSTRAINT "FK_928cbfb00188a2573d54622a73b" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" ADD CONSTRAINT "FK_f867df0c794efb538c10ce7fcf6" FOREIGN KEY ("sale_return_id") REFERENCES "sale_returns"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" ADD CONSTRAINT "FK_b79f6dd05c3f3644b206492070d" FOREIGN KEY ("cash_movement_id") REFERENCES "cash_movements"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" ADD CONSTRAINT "FK_089b83a5ae9a86bd099ea25b0a1" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "audit_logs" ADD CONSTRAINT "FK_bd2726fd31b35443f2245b93ba0" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_schedules" ADD CONSTRAINT "FK_7e5a137a3496008f8b164e7c477" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_kardex" ADD CONSTRAINT "FK_b2cc33702cc65b64e24a8dbdc5a" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inventory_kardex" DROP CONSTRAINT "FK_b2cc33702cc65b64e24a8dbdc5a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_schedules" DROP CONSTRAINT "FK_7e5a137a3496008f8b164e7c477"`,
    );
    await queryRunner.query(
      `ALTER TABLE "audit_logs" DROP CONSTRAINT "FK_bd2726fd31b35443f2245b93ba0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" DROP CONSTRAINT "FK_089b83a5ae9a86bd099ea25b0a1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" DROP CONSTRAINT "FK_b79f6dd05c3f3644b206492070d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" DROP CONSTRAINT "FK_f867df0c794efb538c10ce7fcf6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" DROP CONSTRAINT "FK_928cbfb00188a2573d54622a73b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_credit_movements" DROP CONSTRAINT "FK_ea1afe061a882f0163956441ff5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_return_details" DROP CONSTRAINT "FK_d7779bcb516de9803cf5501117d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_return_details" DROP CONSTRAINT "FK_aaa3d6ac542ad8edf6f27b6dcc6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_adjustments" DROP CONSTRAINT "FK_a6e8e9bb147339f4bb77147863b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_adjustments" DROP CONSTRAINT "FK_aec247181f0d73ffe0393013a15"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipt_details" DROP CONSTRAINT "FK_fdb28b098eb7e115ee29dc0e49b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipt_details" DROP CONSTRAINT "FK_7a9c7a7b70c0000ffe156d32274"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipt_details" DROP CONSTRAINT "FK_b2540b3836d6b7a7ef6a004c402"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_order_details" DROP CONSTRAINT "FK_d3b4369887dd815c0b52023ddca"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_order_details" DROP CONSTRAINT "FK_08f0d16ed60b199a4973097255d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" DROP CONSTRAINT "FK_b0a71a9a9e104b961d370140559"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" DROP CONSTRAINT "FK_f99c74fb0b067062b6d86e89494"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" DROP CONSTRAINT "FK_e56a09f13e9928f1bc8d27799de"`,
    );
    await queryRunner.query(
      `ALTER TABLE "supplier_account_movements" DROP CONSTRAINT "FK_04c710ca67820a0140213a79cfb"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipts" DROP CONSTRAINT "FK_3d446f9431e84982f1230b46530"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_receipts" DROP CONSTRAINT "FK_58c9cb2068e79dab379edf7cade"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_orders" DROP CONSTRAINT "FK_c13036093717212c2c6aa111c73"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchase_orders" DROP CONSTRAINT "FK_d16a885aa88447ccfd010e739b0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_returns" DROP CONSTRAINT "FK_3358c00266a31f21b91a3e27e06"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_returns" DROP CONSTRAINT "FK_03856506a4e28215404052ea76b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_returns" DROP CONSTRAINT "FK_2b61a5fa8b873de80fd16331667"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" DROP CONSTRAINT "FK_0305fd98e6de3df1e0bbff4d296"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" DROP CONSTRAINT "FK_ff07d1ac574d56390cf66820fae"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sale_details" DROP CONSTRAINT "FK_245bcd4eb6fe045d6925d9a0a29"`,
    );
    await queryRunner.query(
      `ALTER TABLE "products" DROP CONSTRAINT "FK_9a5f6868c96e0069e699f33e124"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" DROP CONSTRAINT "FK_bdf2a7de5a1756c2f18022c8867"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" DROP CONSTRAINT "FK_a60ab3f0e2f264f42ca609670b5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" DROP CONSTRAINT "FK_6f4fd35b111b64f4bf16dc983a9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" DROP CONSTRAINT "FK_4e396b4cda5a63eede6b1995ae0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" DROP CONSTRAINT "FK_de9e8914db23c7ec944786fe6b7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_deposits" DROP CONSTRAINT "FK_f79e29ab9cdb036fdcca27c25e8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" DROP CONSTRAINT "FK_269fb6f8ed573d90ecec2ba61db"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" DROP CONSTRAINT "FK_a03ed0aa5eda27cab8ab7f0fb49"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" DROP CONSTRAINT "FK_2a2088e8eaa8f28d8de2bdbb857"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" DROP CONSTRAINT "FK_d211f77ba4a4f32903f0fb73a75"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointments" DROP CONSTRAINT "FK_ccc5bbce58ad6bc96faa428b1e4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_projects" DROP CONSTRAINT "FK_3e03b1e8ed2037debc754b57716"`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_projects" DROP CONSTRAINT "FK_f94606c1c795cbacf8e0abcfb14"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff" DROP CONSTRAINT "FK_cec9365d9fc3a3409158b645f2e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_movements" DROP CONSTRAINT "FK_798030be2b2ae79a0b538e98f73"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_movements" DROP CONSTRAINT "FK_d0601da56263d3985252498c038"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" DROP CONSTRAINT "FK_877867c3d87e255721ca05ec36c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" DROP CONSTRAINT "FK_b64368cdd21c66e5e9e299624b3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" DROP CONSTRAINT "FK_5f282f3656814ec9ca2675aef6f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "sales" DROP CONSTRAINT "FK_c49d95226945ca3a93584f912ca"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_shifts" DROP CONSTRAINT "FK_e85261b9b6b6266844722e86e5f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "cash_shifts" DROP CONSTRAINT "FK_2b50eabd0a634cd363978665969"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" DROP CONSTRAINT "FK_a2cecd1a3531c0b041e29ba46e1"`,
    );
    await queryRunner.query(`DROP TABLE "inventory_kardex"`);
    await queryRunner.query(`DROP TYPE "public"."inventory_reference_type"`);
    await queryRunner.query(`DROP TYPE "public"."inventory_transaction_type"`);
    await queryRunner.query(`DROP TABLE "staff_schedules"`);
    await queryRunner.query(`DROP TABLE "audit_logs"`);
    await queryRunner.query(`DROP TYPE "public"."audit_action"`);
    await queryRunner.query(`DROP TABLE "business_modules"`);
    await queryRunner.query(`DROP TABLE "business_profile"`);
    await queryRunner.query(`DROP TABLE "client_credit_movements"`);
    await queryRunner.query(`DROP TYPE "public"."client_credit_movement_type"`);
    await queryRunner.query(`DROP TABLE "sale_return_details"`);
    await queryRunner.query(`DROP TABLE "stock_adjustments"`);
    await queryRunner.query(`DROP TABLE "purchase_receipt_details"`);
    await queryRunner.query(`DROP TABLE "purchase_order_details"`);
    await queryRunner.query(`DROP TABLE "supplier_account_movements"`);
    await queryRunner.query(
      `DROP TYPE "public"."supplier_account_movement_type"`,
    );
    await queryRunner.query(`DROP TABLE "purchase_receipts"`);
    await queryRunner.query(`DROP TABLE "purchase_orders"`);
    await queryRunner.query(`DROP TYPE "public"."purchase_order_status"`);
    await queryRunner.query(`DROP TABLE "suppliers"`);
    await queryRunner.query(`DROP TABLE "sale_returns"`);
    await queryRunner.query(`DROP TYPE "public"."refund_method"`);
    await queryRunner.query(`DROP TABLE "sale_details"`);
    await queryRunner.query(`DROP TABLE "products"`);
    await queryRunner.query(`DROP TYPE "public"."product_sale_mode"`);
    await queryRunner.query(`DROP TYPE "public"."product_unit_type"`);
    await queryRunner.query(`DROP TABLE "categories"`);
    await queryRunner.query(`DROP TABLE "appointment_deposits"`);
    await queryRunner.query(`DROP TYPE "public"."appointment_deposit_status"`);
    await queryRunner.query(`DROP TYPE "public"."payment_method"`);
    await queryRunner.query(`DROP TABLE "payment_transactions"`);
    await queryRunner.query(`DROP TYPE "public"."payment_transaction_status"`);
    await queryRunner.query(
      `DROP TYPE "public"."payment_transaction_reference_type"`,
    );
    await queryRunner.query(`DROP TYPE "public"."payment_gateway"`);
    await queryRunner.query(`DROP TABLE "appointments"`);
    await queryRunner.query(`DROP TYPE "public"."appointment_source"`);
    await queryRunner.query(`DROP TYPE "public"."appointment_status"`);
    await queryRunner.query(`DROP TABLE "services"`);
    await queryRunner.query(`DROP TABLE "appointment_projects"`);
    await queryRunner.query(`DROP TYPE "public"."appointment_project_status"`);
    await queryRunner.query(`DROP TABLE "staff"`);
    await queryRunner.query(`DROP TABLE "cash_movements"`);
    await queryRunner.query(`DROP TYPE "public"."cash_movement_type"`);
    await queryRunner.query(`DROP TABLE "sales"`);
    await queryRunner.query(`DROP TYPE "public"."sale_status"`);
    await queryRunner.query(`DROP TYPE "public"."sale_payment_method"`);
    await queryRunner.query(`DROP TABLE "clients"`);
    await queryRunner.query(`DROP TABLE "cash_shifts"`);
    await queryRunner.query(`DROP TYPE "public"."cash_shift_status"`);
    await queryRunner.query(`DROP TABLE "cash_registers"`);
    await queryRunner.query(`DROP TABLE "roles"`);
    await queryRunner.query(`DROP TABLE "users"`);
  }
}

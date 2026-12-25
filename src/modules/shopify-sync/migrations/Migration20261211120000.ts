import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261211120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "shopify_sync_log" (
        "id" text not null,
        "source" text check ("source" in ('webhook', 'manual', 'bulk', 'pull', 'prices')) not null,
        "topic" text null,
        "status" text check ("status" in ('received', 'queued', 'processing', 'success', 'failed', 'ignored', 'rejected', 'error')) not null default 'received',
        "webhook_id" text null,
        "url" text null,
        "shop_domain" text null,
        "shopify_product_id" text null,
        "handle" text null,
        "title" text null,
        "message" text null,
        "error" text null,
        "attempts" integer not null default 0,
        "duplicates" integer not null default 0,
        "duration_ms" integer null,
        "metadata" jsonb null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null,
        constraint "shopify_sync_log_pkey" primary key ("id")
      );
    `)
    this.addSql(
      `create unique index if not exists "IDX_shopify_sync_log_webhook_id_unique" on "shopify_sync_log" ("webhook_id") where webhook_id IS NOT NULL and deleted_at is null;`
    )
    this.addSql(
      `create index if not exists "IDX_shopify_sync_log_status" on "shopify_sync_log" ("status") where deleted_at is null;`
    )
    this.addSql(
      `create index if not exists "IDX_shopify_sync_log_shopify_product_id" on "shopify_sync_log" ("shopify_product_id") where deleted_at is null;`
    )
    this.addSql(
      `create index if not exists "IDX_shopify_sync_log_deleted_at" on "shopify_sync_log" ("deleted_at") where deleted_at is null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shopify_sync_log" cascade;`)
  }
}

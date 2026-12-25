import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261211000000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "shopify_product_sync" (
        "id" text not null,
        "shopify_product_id" text not null,
        "product_id" text null,
        "title" text not null,
        "handle" text null,
        "status" text check ("status" in ('pending', 'queued', 'synced', 'failed', 'deleted')) not null default 'pending',
        "pending_action" text check ("pending_action" in ('sync', 'delete')) not null default 'sync',
        "payload" jsonb not null,
        "attempts" integer not null default 0,
        "last_error" text null,
        "synced_at" timestamptz null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null,
        constraint "shopify_product_sync_pkey" primary key ("id")
      );
    `)
    this.addSql(
      `create unique index if not exists "IDX_shopify_product_sync_shopify_product_id_unique" on "shopify_product_sync" ("shopify_product_id") where deleted_at is null;`
    )
    this.addSql(
      `create index if not exists "IDX_shopify_product_sync_status" on "shopify_product_sync" ("status") where deleted_at is null;`
    )
    this.addSql(
      `create index if not exists "IDX_shopify_product_sync_deleted_at" on "shopify_product_sync" ("deleted_at") where deleted_at is null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shopify_product_sync" cascade;`)
  }
}

import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Settings edited in the admin, and the last run of each scheduled job. */
export class Migration20261226000000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "shopify_sync_setting" (
        "id" text not null,
        "key" text not null,
        "value" jsonb not null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null,
        constraint "shopify_sync_setting_pkey" primary key ("id")
      );
    `)
    this.addSql(
      `create unique index if not exists "IDX_shopify_sync_setting_key_unique" on "shopify_sync_setting" ("key") where deleted_at is null;`
    )
    this.addSql(
      `create index if not exists "IDX_shopify_sync_setting_deleted_at" on "shopify_sync_setting" ("deleted_at") where deleted_at is null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shopify_sync_setting" cascade;`)
  }
}

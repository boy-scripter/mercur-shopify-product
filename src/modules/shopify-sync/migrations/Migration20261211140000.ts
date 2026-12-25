import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261211140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`
      create table if not exists "shopify_sync_run" (
        "id" text not null,
        "type" text check ("type" in ('unsynced', 'all')) not null,
        "status" text check ("status" in ('running', 'done', 'cancelled')) not null default 'running',
        "total" integer not null default 0,
        "next_index" integer not null default 0,
        "batch_end" integer not null default 0,
        "batch_size" integer not null default 20,
        "current_seq" integer not null default 0,
        "succeeded" integer not null default 0,
        "failed" integer not null default 0,
        "skipped" integer not null default 0,
        "resumes" integer not null default 0,
        "last_progress_at" timestamptz not null,
        "finished_at" timestamptz null,
        "items" jsonb not null,
        "failures" jsonb null,
        "created_at" timestamptz not null default now(),
        "updated_at" timestamptz not null default now(),
        "deleted_at" timestamptz null,
        constraint "shopify_sync_run_pkey" primary key ("id")
      );
    `)
    this.addSql(
      `create unique index if not exists "IDX_shopify_sync_run_status_unique" on "shopify_sync_run" ("status") where status = 'running' and deleted_at is null;`
    )
    this.addSql(
      `create index if not exists "IDX_shopify_sync_run_deleted_at" on "shopify_sync_run" ("deleted_at") where deleted_at is null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shopify_sync_run" cascade;`)
  }
}

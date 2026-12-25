import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Adds the `reconcile` log source (nightly reconcile job). */
export class Migration20261212000000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table "shopify_sync_log" drop constraint if exists "shopify_sync_log_source_check";`)
    this.addSql(`
      alter table "shopify_sync_log" add constraint "shopify_sync_log_source_check"
      check ("source" in ('webhook', 'manual', 'bulk', 'pull', 'prices', 'reconcile'));
    `)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "shopify_sync_log" drop constraint if exists "shopify_sync_log_source_check";`)
    this.addSql(`
      alter table "shopify_sync_log" add constraint "shopify_sync_log_source_check"
      check ("source" in ('webhook', 'manual', 'bulk', 'pull', 'prices'));
    `)
  }
}

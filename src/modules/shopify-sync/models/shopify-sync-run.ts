import { model } from "@medusajs/framework/utils"
import { RUN_STATUSES, RUN_TYPES } from "../../../lib/constants"

/**
 * One Sync Unsynced / Sync All click. Only ONE batch is queued at a time; the next one is
 * queued when the current one finishes. Progress is stored here, so a stuck run can be
 * resumed from `next_index` instead of starting over.
 */
export const ShopifySyncRun = model
  .define("shopify_sync_run", {
    id: model.id({ prefix: "spsrun" }).primaryKey(),
    type: model.enum([...RUN_TYPES]),
    status: model.enum([...RUN_STATUSES]).default("running"),
    total: model.number().default(0),
    /** Items before this index are finished. */
    next_index: model.number().default(0),
    /** End (exclusive) of the in-flight batch. */
    batch_end: model.number().default(0),
    batch_size: model.number().default(20),
    /** Fencing token, see lib/run.ts. */
    current_seq: model.number().default(0),
    succeeded: model.number().default(0),
    failed: model.number().default(0),
    skipped: model.number().default(0),
    resumes: model.number().default(0),
    /** Bumped at start, after every finished product and every batch hand-over. */
    last_progress_at: model.dateTime(),
    finished_at: model.dateTime().nullable(),
    /** [{ s: shopify_product_id, a: "sync" | "delete" }] in processing order. */
    items: model.json(),
    /** Newest failures: [{ handle, error }]. */
    failures: model.json().nullable(),
  })
  .indexes([
    // At most one running run at any time (a second click gets a clear conflict error).
    { on: ["status"], unique: true, where: "status = 'running'" },
  ])

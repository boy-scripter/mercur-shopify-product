export const SHOPIFY_SYNC_MODULE = "shopifySync"

export const SYNC_STATUSES = [
  "pending",
  "queued",
  "synced",
  "failed",
  "deleted",
] as const
export type SyncStatus = (typeof SYNC_STATUSES)[number]

export const SYNC_ACTIONS = ["sync", "delete"] as const
export type SyncAction = (typeof SYNC_ACTIONS)[number]

export const ShopifySyncEvents = {
  PRODUCT_SYNC: "shopify-sync.product.sync",
  PRODUCT_DELETE: "shopify-sync.product.delete",
  PULL: "shopify-sync.pull",
  PRICES_SYNC: "shopify-sync.prices.sync",
  /** One event = one batch of products, processed one by one (see enqueue.ts). */
  PRODUCTS_BATCH: "shopify-sync.products.batch",
  /** One batch of a tracked run (Sync Unsynced / Sync All). See lib/run.ts. */
  RUN_BATCH: "shopify-sync.run.batch",
} as const

/** Metadata keys written on master products and variants. */
export const PRODUCT_METADATA_KEY = "shopify_product_id"
export const VARIANT_METADATA_KEY = "shopify_variant_id"
/** The SKU the sync last gave an offer. An offer that still has it follows SKU changes in Shopify. */
export const OFFER_SKU_METADATA_KEY = "shopify_sku"

/** Recorded as `created_by` / `updated_by` on offers created by the sync. */
export const SYNC_ACTOR = "shopify-sync"

/** Retries for workflow steps and for event delivery. */
export const STEP_MAX_RETRIES = 3
export const EVENT_ATTEMPTS = 3

export const DEFAULT_API_VERSION = "2026-10"

/** Products per batch event. Override with SHOPIFY_SYNC_BATCH_SIZE (or the `batchSize` option). */
export const DEFAULT_BATCH_SIZE = 20

/** Log rows older than this are purged daily. Override with SHOPIFY_SYNC_LOG_RETENTION_DAYS. */
export const DEFAULT_LOG_RETENTION_DAYS = 30

/** When the nightly reconcile job runs (server time). Override with SHOPIFY_RECONCILE_SCHEDULE. */
export const DEFAULT_RECONCILE_SCHEDULE = "0 2 * * *"

/** When the daily log-purge job runs (server time). Override with SHOPIFY_LOG_PURGE_SCHEDULE. */
export const DEFAULT_LOG_PURGE_SCHEDULE = "0 3 * * *"

/** How often the stuck-run auto-resume job runs (server time). Override with SHOPIFY_AUTO_RESUME_SCHEDULE. */
export const DEFAULT_AUTO_RESUME_SCHEDULE = "*/5 * * * *"

/** How often the plugin checks that its Shopify webhooks still exist. */
export const DEFAULT_WEBHOOK_CHECK_SCHEDULE = "0 * * * *"

/** Path of the webhook endpoint (src/api/hooks/shopify). */
export const WEBHOOK_PATH = "/hooks/shopify"

/** Max handles / URLs accepted by one manual sync request (it runs inside the request). */
export const MAX_MANUAL_HANDLES = 10

export const LOG_SOURCES = ["webhook", "manual", "bulk", "pull", "prices", "reconcile"] as const
export type LogSource = (typeof LOG_SOURCES)[number]

/**
 * received   webhook accepted, being enqueued
 * queued     event emitted, waiting for the worker
 * processing worker is running the workflow
 * success    done
 * failed     workflow failed (see `error`)
 * ignored    valid delivery we do not act on (other topic, delete of unknown product)
 * rejected   bad HMAC signature
 * error      webhook accepted but could not be enqueued (Shopify will redeliver)
 */
export const LOG_STATUSES = [
  "received",
  "queued",
  "processing",
  "success",
  "failed",
  "ignored",
  "rejected",
  "error",
] as const
export type LogStatus = (typeof LOG_STATUSES)[number]

export const RUN_TYPES = ["unsynced", "all"] as const
export const RUN_STATUSES = ["running", "done", "cancelled"] as const

/** A running run with no finished product for this long counts as stuck. Env SHOPIFY_SYNC_STUCK_MINUTES. */
export const DEFAULT_STUCK_MINUTES = 5

/** Auto-resume (off unless SHOPIFY_SYNC_AUTO_RESUME=true) gives up after this many resumes per run. */
export const DEFAULT_AUTO_RESUME_MAX = 3

/** Failed products remembered on the run record (the newest ones). */
export const MAX_RUN_FAILURES = 20

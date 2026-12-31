import type { LogSource, LogStatus } from "./constants"

export type ShopifySyncOptions = {
  /** e.g. my-shop.myshopify.com */
  shopDomain: string
  /** Shopify app Client ID (from Partners / Develop apps). Preferred auth. */
  clientId?: string
  /** Shopify app Client Secret. Used for client_credentials token exchange and webhook HMAC. */
  clientSecret?: string
  /**
   * Optional static Admin API token (`shpat_...`).
   * If omitted, the plugin exchanges clientId/clientSecret for a ~24h token
   * via `shopify.auth.clientCredentials()` and caches/refreshes it automatically.
   */
  accessToken?: string
  /** Secret used to sign webhooks (HMAC-SHA256). Falls back to clientSecret. */
  webhookSecret?: string
  /**
   * Public https URL of this API, used to create the Shopify webhooks automatically
   * (env SHOPIFY_WEBHOOK_BASE_URL). Can also be set in Admin -> Shopify Sync -> Settings.
   */
  webhookBaseUrl?: string
  /** Shipping profile attached to every master product and every vendor offer. */
  shippingProfileId: string
  /** ISO currency code the Shopify prices are in, e.g. "usd". */
  currencyCode: string
  /** Defaults to 2026-10. */
  apiVersion?: string
  /** Products per batch event. Default 20 (env SHOPIFY_SYNC_BATCH_SIZE). */
  batchSize?: number
  /** Days to keep sync/webhook logs. Default 30 (env SHOPIFY_SYNC_LOG_RETENTION_DAYS). */
  logRetentionDays?: number
  /**
   * Cron for the nightly reconcile job that queues products changed in Shopify
   * (to catch missed webhooks). Default "0 2 * * *" (env SHOPIFY_RECONCILE_SCHEDULE).
   */
  reconcileSchedule?: string
  /**
   * Cron for the daily log-purge job (server time).
   * Default "0 3 * * *" (env SHOPIFY_LOG_PURGE_SCHEDULE).
   */
  logPurgeSchedule?: string
  /**
   * Cron for the stuck-run auto-resume job (server time).
   * Default every 5 minutes (env SHOPIFY_AUTO_RESUME_SCHEDULE).
   */
  autoResumeSchedule?: string
  /**
   * When true, products missing from Shopify are queued for deletion by the
   * nightly reconcile. Default false — they are only counted and reported
   * (env SHOPIFY_RECONCILE_DELETE).
   */
  reconcileDeletes?: boolean
  /**
   * Check the Shopify webhooks as soon as the server starts. Default true (env SHOPIFY_RUN_ON_BOOT).
   * When false, only the schedule (hourly by default) and "Run now" trigger the check.
   */
  runOnBoot?: boolean
}

/** Named and measured like Mercur's variant fields: grams and centimetres. Unset in Shopify = left out. */
export type VariantMeasurements = {
  weight?: number
  length?: number
  width?: number
  height?: number
}

export type ShopifyVariant = {
  id: string
  title: string
  sku: string | null
  /** Decimal string as sent by Shopify, e.g. "19.99". */
  price: string
  /** Option name -> option value. */
  options: Record<string, string>
  /** Only set by `withMeasurements`: product webhooks and stored payloads do not carry them. */
  measurements?: VariantMeasurements
}

export type ShopifyProduct = {
  id: string
  title: string
  handle: string
  body_html: string | null
  status: "active" | "draft" | "archived"
  options: { name: string; values: string[] }[]
  variants: ShopifyVariant[]
  image_urls: string[]
}

export type SyncLogInput = {
  source: LogSource
  status?: LogStatus
  topic?: string | null
  webhook_id?: string | null
  url?: string | null
  shop_domain?: string | null
  shopify_product_id?: string | null
  handle?: string | null
  title?: string | null
  message?: string | null
  error?: string | null
  attempts?: number
  duplicates?: number
  duration_ms?: number | null
  metadata?: Record<string, unknown> | null
}

export type SyncLogPatch = Partial<SyncLogInput>

export type SyncLogRecord = {
  id: string
  status: LogStatus
  attempts: number
  duplicates: number
}

export type RunType = "unsynced" | "all"
export type RunStatus = "running" | "done" | "cancelled"

/** One product of a run: Shopify product id + what to do with it. */
export type RunItem = { s: string; a: "sync" | "delete" }
export type RunFailure = { handle: string; error: string }

export type RunRecord = {
  id: string
  type: RunType
  status: RunStatus
  total: number
  /** Items before this index are finished (done, failed or skipped). */
  next_index: number
  /** End (exclusive) of the batch that is queued / running now. */
  batch_end: number
  batch_size: number
  /** Fencing token: bumped for every batch and every resume. Old jobs with another seq stop. */
  current_seq: number
  succeeded: number
  failed: number
  skipped: number
  resumes: number
  last_progress_at: Date | string
  finished_at: Date | string | null
  /** Only loaded when asked for (it can be large). */
  items?: RunItem[]
  failures: RunFailure[] | null
  created_at: Date | string
  updated_at: Date | string
}

export type RunInput = Omit<RunRecord, "id" | "created_at" | "updated_at" | "finished_at"> & {
  finished_at?: Date | null
}
export type RunPatch = Partial<RunInput>

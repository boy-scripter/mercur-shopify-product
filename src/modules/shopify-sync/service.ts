import { MedusaService } from "@medusajs/framework/utils"
import {
  DEFAULT_API_VERSION,
  DEFAULT_BATCH_SIZE,
  DEFAULT_AUTO_RESUME_SCHEDULE,
  DEFAULT_LOG_PURGE_SCHEDULE,
  DEFAULT_LOG_RETENTION_DAYS,
  DEFAULT_RECONCILE_SCHEDULE,
  SYNC_STATUSES,
  SyncStatus,
} from "../../lib/constants"
import { formatError } from "../../lib/errors"
import { defaultSettings, EMPTY_JOB_STATE, mergeSettings } from "../../lib/settings"
import type { JobKey, JobState, ShopifySyncSettings } from "../../lib/settings"
import type {
  RunInput,
  RunPatch,
  RunRecord,
  ShopifyProduct,
  ShopifySyncOptions,
  SyncLogInput,
  SyncLogPatch,
  SyncLogRecord,
} from "../../lib/types"
import { ShopifyProductSync } from "./models/shopify-product-sync"
import { ShopifySyncLog } from "./models/shopify-sync-log"
import { ShopifySyncRun } from "./models/shopify-sync-run"
import { ShopifySyncSetting } from "./models/shopify-sync-setting"

const SETTINGS_KEY = "settings"

const toPositiveInt = (value: unknown, fallback: number): number => {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

/** Run columns without `items` (it can hold thousands of entries). */
const RUN_LIST_FIELDS = [
  "id",
  "type",
  "status",
  "total",
  "next_index",
  "batch_end",
  "batch_size",
  "current_seq",
  "succeeded",
  "failed",
  "skipped",
  "resumes",
  "last_progress_at",
  "finished_at",
  "failures",
  "created_at",
  "updated_at",
]

const toBoolean = (value: unknown, fallback: boolean): boolean => {
  if (typeof value === "boolean") return value
  if (typeof value === "string") {
    return ["true", "1", "yes", "on"].includes(value.trim().toLowerCase())
  }
  return fallback
}

const REQUIRED_OPTIONS: (keyof ShopifySyncOptions)[] = [
  "shopDomain",
  "shippingProfileId",
  "currencyCode",
]

function resolveOptions(options: Partial<ShopifySyncOptions> = {}): ShopifySyncOptions {
  const missing = REQUIRED_OPTIONS.filter((key) => !options[key])
  const hasClientCredentials = Boolean(options.clientId && options.clientSecret)
  const hasStaticToken = Boolean(options.accessToken)
  if (!missing.length && !hasClientCredentials && !hasStaticToken) {
    missing.push("clientId", "clientSecret")
  }
  if (missing.length) {
    throw new Error(
      `Shopify sync: missing plugin options: ${missing.join(", ")} ` +
        `(provide clientId+clientSecret, or a static accessToken)`
    )
  }
  return {
    ...(options as ShopifySyncOptions),
    currencyCode: options.currencyCode!.toLowerCase(),
    // Webhook HMAC falls back to the client secret when no separate secret is set.
    webhookSecret: options.webhookSecret ?? options.clientSecret,
    apiVersion: options.apiVersion ?? DEFAULT_API_VERSION,
    batchSize: toPositiveInt(options.batchSize ?? process.env.SHOPIFY_SYNC_BATCH_SIZE, DEFAULT_BATCH_SIZE),
    logRetentionDays: toPositiveInt(
      options.logRetentionDays ?? process.env.SHOPIFY_SYNC_LOG_RETENTION_DAYS,
      DEFAULT_LOG_RETENTION_DAYS
    ),
    reconcileSchedule: options.reconcileSchedule ?? process.env.SHOPIFY_RECONCILE_SCHEDULE ?? DEFAULT_RECONCILE_SCHEDULE,
    logPurgeSchedule: options.logPurgeSchedule ?? process.env.SHOPIFY_LOG_PURGE_SCHEDULE ?? DEFAULT_LOG_PURGE_SCHEDULE,
    autoResumeSchedule:
      options.autoResumeSchedule ?? process.env.SHOPIFY_AUTO_RESUME_SCHEDULE ?? DEFAULT_AUTO_RESUME_SCHEDULE,
    reconcileDeletes: toBoolean(options.reconcileDeletes ?? process.env.SHOPIFY_RECONCILE_DELETE, false),
    runOnBoot: toBoolean(options.runOnBoot ?? process.env.SHOPIFY_RUN_ON_BOOT, true),
  }
}

class ShopifySyncModuleService extends MedusaService({
  ShopifyProductSync,
  ShopifySyncLog,
  ShopifySyncRun,
  ShopifySyncSetting,
}) {
  protected readonly options_: ShopifySyncOptions

  constructor(container: Record<string, unknown>, options: Partial<ShopifySyncOptions>) {
    // eslint-disable-next-line prefer-rest-params
    super(...arguments)
    this.options_ = resolveOptions(options)
  }

  getOptions(): ShopifySyncOptions {
    return this.options_
  }

  /* ---------- settings edited in the admin ---------- */

  /** Saved settings over the plugin options. `saved_at` is null until the first save. */
  async getSettingsRecord(): Promise<{ settings: ShopifySyncSettings; saved_at: Date | null }> {
    const row = await this.findSetting_(SETTINGS_KEY)
    const defaults = defaultSettings(this.options_)
    if (!row) return { settings: defaults, saved_at: null }
    // Safe cast: this key is only written by saveSettings, after schema validation.
    const saved = row.value as unknown as Partial<ShopifySyncSettings>
    return { settings: mergeSettings(defaults, saved), saved_at: new Date(row.updated_at) }
  }

  async getSettings(): Promise<ShopifySyncSettings> {
    return (await this.getSettingsRecord()).settings
  }

  async saveSettings(settings: ShopifySyncSettings): Promise<void> {
    await this.saveSetting_(SETTINGS_KEY, settings)
  }

  async getJobState(key: JobKey): Promise<JobState> {
    const row = await this.findSetting_(`job:${key}`)
    // Safe cast: `job:*` keys are only written by saveJobState.
    return { ...EMPTY_JOB_STATE, ...(row?.value as unknown as Partial<JobState> | undefined) }
  }

  async saveJobState(key: JobKey, patch: Partial<JobState>): Promise<void> {
    await this.saveSetting_(`job:${key}`, { ...(await this.getJobState(key)), ...patch })
  }

  private async findSetting_(key: string) {
    const [row] = await this.listShopifySyncSettings({ key }, { take: 1 })
    return row ?? null
  }

  private async saveSetting_(key: string, value: Record<string, unknown>) {
    const existing = await this.findSetting_(key)
    if (existing) await this.updateShopifySyncSettings({ id: existing.id, value })
    else await this.createShopifySyncSettings({ key, value })
  }

  /** Webhook create/update: store the latest payload and queue the row. */
  async upsertFromWebhook(product: ShopifyProduct) {
    return this.upsert_(product, { status: "queued", pending_action: "sync" })
  }

  /** Manual sync: store the live Shopify payload and queue the row. */
  async upsertFromManual(product: ShopifyProduct) {
    return this.upsert_(product, { status: "queued", pending_action: "sync" })
  }

  /**
   * Reconcile (nightly): new Shopify products are stored as `pending` rows;
   * known ones get their payload refreshed only when the live payload differs
   * from what we stored. `changed: true` means the product needs a sync.
   */
  async upsertFromReconcile(product: ShopifyProduct) {
    const data = {
      title: product.title,
      handle: product.handle,
      payload: product as unknown as Record<string, unknown>,
    }
    const existing = await this.findByShopifyId(product.id)
    if (!existing) {
      const row = await this.createShopifyProductSyncs({
        shopify_product_id: product.id,
        status: "pending",
        pending_action: "sync",
        ...data,
      })
      return { row, changed: true }
    }
    const unchanged =
      existing.payload != null && JSON.stringify(existing.payload) === JSON.stringify(product)
    if (unchanged) return { row: existing, changed: false }
    await this.updateShopifyProductSyncs({ id: existing.id, ...data })
    return { row: { ...existing, ...data }, changed: true }
  }

  /** Pull: add new products as `pending`, refresh the payload of known ones. */
  async upsertFromPull(product: ShopifyProduct) {
    const existing = await this.findByShopifyId(product.id)
    if (!existing) {
      return this.upsert_(product, { status: "pending", pending_action: "sync" })
    }
    return this.updateShopifyProductSyncs({
      id: existing.id,
      title: product.title,
      handle: product.handle,
      payload: product as unknown as Record<string, unknown>,
    })
  }

  async findByShopifyId(shopifyProductId: string) {
    const [row] = await this.listShopifyProductSyncs(
      { shopify_product_id: shopifyProductId },
      { take: 1 }
    )
    return row ?? null
  }

  async markQueued(ids: string[]) {
    if (!ids.length) return
    await this.updateShopifyProductSyncs(ids.map((id) => ({ id, status: "queued" as const })))
  }

  async markSynced(id: string, productId: string) {
    await this.updateShopifyProductSyncs({
      id,
      status: "synced",
      pending_action: "sync",
      product_id: productId,
      last_error: null,
      synced_at: new Date(),
    })
  }

  /** Fresh sync: the old master product was deleted; untrack it so the next sync creates fresh. */
  async resetForCreate(id: string) {
    await this.updateShopifyProductSyncs({
      id,
      product_id: null,
      last_error: null,
    })
  }

  async markDeleted(id: string) {
    await this.updateShopifyProductSyncs({
      id,
      status: "deleted",
      pending_action: "sync",
      last_error: null,
      synced_at: new Date(),
    })
  }

  async markFailed(shopifyProductId: string, error: unknown) {
    const row = await this.findByShopifyId(shopifyProductId)
    if (!row) return
    await this.updateShopifyProductSyncs({
      id: row.id,
      status: "failed",
      attempts: row.attempts + 1,
      last_error: formatError(error),
    })
  }

  async countByStatus(): Promise<Record<SyncStatus, number>> {
    const entries = await Promise.all(
      SYNC_STATUSES.map(async (status) => {
        const [, count] = await this.listAndCountShopifyProductSyncs({ status }, { take: 1 })
        return [status, count] as const
      })
    )
    return Object.fromEntries(entries) as Record<SyncStatus, number>
  }

  /* ---------- sync / webhook log ---------- */

  async createLog(data: SyncLogInput): Promise<SyncLogRecord> {
    const row = await this.createShopifySyncLogs(data as any)
    return row as unknown as SyncLogRecord
  }

  async updateLog(id: string, patch: SyncLogPatch) {
    await this.updateShopifySyncLogs({ id, ...patch } as any)
  }

  /** Worker picked the job up: status processing, attempt counter +1, old error cleared. */
  async startLogAttempt(id: string) {
    const row = await this.retrieveShopifySyncLog(id)
    await this.updateShopifySyncLogs({
      id,
      status: "processing",
      attempts: row.attempts + 1,
      error: null,
    } as any)
  }

  async findLogByWebhookId(webhookId: string): Promise<SyncLogRecord | null> {
    const [row] = await this.listShopifySyncLogs({ webhook_id: webhookId }, { take: 1 })
    return row ? (row as unknown as SyncLogRecord) : null
  }

  async bumpDuplicate(row: SyncLogRecord) {
    await this.updateShopifySyncLogs({ id: row.id, duplicates: row.duplicates + 1 } as any)
  }

  /** Deletes log rows older than `days`. Returns how many were removed. */
  async purgeLogs(days: number): Promise<number> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    const old = await this.listShopifySyncLogs(
      { created_at: { $lt: cutoff } } as any,
      { select: ["id"], take: 5000 }
    )
    if (old.length) await this.deleteShopifySyncLogs(old.map((row) => row.id))
    return old.length
  }

  /* ---------- tracked runs (Sync Unsynced / Sync All) ---------- */

  async createRun(data: RunInput): Promise<RunRecord> {
    const row = await this.createShopifySyncRuns(data as any)
    return row as unknown as RunRecord
  }

  async updateRun(id: string, patch: RunPatch) {
    await this.updateShopifySyncRuns({ id, ...patch } as any)
  }

  /** One run. `items` (the full product list) is loaded only with withItems. */
  async getRun(id: string, withItems = false): Promise<RunRecord | null> {
    const [row] = await this.listShopifySyncRuns(
      { id },
      { take: 1, ...(withItems ? {} : { select: RUN_LIST_FIELDS }) }
    )
    return row ? (row as unknown as RunRecord) : null
  }

  /** Cheap per-product check: is this batch still the current one? */
  async getRunState(id: string): Promise<{ status: string; current_seq: number } | null> {
    const [row] = await this.listShopifySyncRuns(
      { id },
      { take: 1, select: ["id", "status", "current_seq"] }
    )
    return row ? { status: row.status, current_seq: row.current_seq } : null
  }

  async findActiveRun(): Promise<RunRecord | null> {
    const [row] = await this.listShopifySyncRuns(
      { status: "running" },
      { take: 1, select: RUN_LIST_FIELDS }
    )
    return row ? (row as unknown as RunRecord) : null
  }

  async listRecentRuns(take = 5): Promise<RunRecord[]> {
    const rows = await this.listShopifySyncRuns(
      {},
      { take, order: { created_at: "DESC" }, select: RUN_LIST_FIELDS }
    )
    return rows as unknown as RunRecord[]
  }

  /** Marks the rows of these Shopify products `queued`. */
  async queueByShopifyIds(shopifyProductIds: string[]) {
    if (!shopifyProductIds.length) return
    const rows = await this.listShopifyProductSyncs(
      { shopify_product_id: shopifyProductIds },
      { select: ["id"], take: shopifyProductIds.length }
    )
    await this.markQueued(rows.map((row) => row.id))
  }

  /** A run was cancelled: rows still waiting in its batch go back to `pending`. */
  async revertQueued(shopifyProductIds: string[]) {
    if (!shopifyProductIds.length) return
    const rows = await this.listShopifyProductSyncs(
      { shopify_product_id: shopifyProductIds, status: "queued" },
      { select: ["id"], take: shopifyProductIds.length }
    )
    if (rows.length) {
      await this.updateShopifyProductSyncs(rows.map((row) => ({ id: row.id, status: "pending" as const })))
    }
  }

  private async upsert_(
    product: ShopifyProduct,
    state: { status: SyncStatus; pending_action: "sync" | "delete" }
  ) {
    const data = {
      ...state,
      title: product.title,
      handle: product.handle,
      payload: product as unknown as Record<string, unknown>,
    }
    const existing = await this.findByShopifyId(product.id)
    if (existing) {
      return this.updateShopifyProductSyncs({ id: existing.id, ...data })
    }
    return this.createShopifyProductSyncs({ shopify_product_id: product.id, ...data })
  }
}

export default ShopifySyncModuleService

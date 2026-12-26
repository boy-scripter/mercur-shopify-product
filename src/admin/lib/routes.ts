/**
 * Hand-typed contract of the plugin's admin API (src/api/admin/shopify-sync).
 * Codegen does not scan plugin routes, so these types are maintained by hand.
 */
export type SyncStatus = "pending" | "queued" | "synced" | "failed" | "deleted"

export type SyncRow = {
  id: string
  shopify_product_id: string
  product_id: string | null
  title: string
  handle: string | null
  status: SyncStatus
  pending_action: "sync" | "delete"
  attempts: number
  last_error: string | null
  synced_at: string | null
  updated_at: string
}

export type ListProductsInput = { limit?: number; offset?: number; status?: SyncStatus }

export type ListProductsOutput = {
  products: SyncRow[]
  count: number
  limit: number
  offset: number
  counts: Record<SyncStatus, number>
}

export type LogSource = "webhook" | "manual" | "bulk" | "pull" | "prices" | "reconcile"
export type LogStatus =
  | "received"
  | "queued"
  | "processing"
  | "success"
  | "failed"
  | "ignored"
  | "rejected"
  | "error"

export type SyncLogRow = {
  id: string
  source: LogSource
  topic: string | null
  status: LogStatus
  webhook_id: string | null
  url: string | null
  shop_domain: string | null
  shopify_product_id: string | null
  handle: string | null
  title: string | null
  message: string | null
  error: string | null
  attempts: number
  duplicates: number
  duration_ms: number | null
  metadata: Record<string, unknown> | null
  created_at: string
  updated_at: string
}

export type ListLogsInput = {
  limit?: number
  offset?: number
  status?: LogStatus
  source?: LogSource
  q?: string
}

export type ListLogsOutput = { logs: SyncLogRow[]; count: number; limit: number; offset: number }

export type ManualSyncResult = {
  input: string
  handle: string | null
  ok: boolean
  title?: string
  product_id?: string
  error?: string
}

export type ManualSyncOutput = { results: ManualSyncResult[] }

export type StartedOutput = { started: true }
export type QueuedOutput = { queued: number; run_id?: string | null }

export type RunFailure = { handle: string; error: string }

export type RunRow = {
  id: string
  type: "unsynced" | "all"
  status: "running" | "done" | "cancelled"
  total: number
  next_index: number
  batch_end: number
  batch_size: number
  succeeded: number
  failed: number
  skipped: number
  resumes: number
  last_progress_at: string
  finished_at: string | null
  failures: RunFailure[] | null
  created_at: string
  stuck: boolean
  idle_seconds: number
}

export type RunsOutput = { active: RunRow | null; recent: RunRow[]; stuck_after_seconds: number }

/** Dry run of one sync: what would be created / updated / deleted. */
export type PreviewVariant = {
  title: string
  sku: string | null
  price: string
  options: Record<string, string>
  action: "create" | "update" | "remove"
}

export type PreviewOutput = {
  row_id: string
  shopify_product_id: string
  handle: string | null
  title: string
  action: "create" | "update" | "noop"
  product_id: string | null
  changed_fields: string[]
  variants: PreviewVariant[]
  offers: { create: number; update: number; price_changes: number; estimated: boolean } | null
  offers_error: string | null
}

export type ByProductOutput = { row: SyncRow | null }

export type FreshSyncInput = { $id: string; source?: "live" | "stored" }
export type FreshSyncOutput = { ok: true; product_id?: string }

export type DeleteProductInput = { $id: string; mode: "hard" | "soft" }
export type DeleteProductOutput = { deleted: true }

export type JobKey = "reconcile" | "purge" | "auto_resume" | "webhooks"
export type JobSettings = { enabled: boolean; schedule: string }

export type ShopifySyncSettings = {
  timezone: string
  jobs: Record<JobKey, JobSettings>
  webhook_base_url: string | null
  batch_size: number
  log_retention_days: number
  reconcile_deletes: boolean
  stuck_minutes: number
  auto_resume_max: number
}

export type JobInfo = {
  key: JobKey
  last_run_at: string | null
  next_run_at: string | null
  status: "running" | "success" | "failed" | null
  message: string | null
  run_requested: boolean
}

export type SettingsOutput = { settings: ShopifySyncSettings; jobs: JobInfo[] }

export type WebhookSubscription = { id: string; topic: string; uri: string }
export type WebhooksOutput = {
  url: string | null
  topics: { topic: string; active: boolean }[]
  others: WebhookSubscription[]
}

/** Mirrors `client.admin.shopifySync.*` (kebab-case path, `$` prefix for path params). */
export type ShopifySyncClient = {
  admin: {
    shopifySync: {
      products: {
        query: (input?: ListProductsInput) => Promise<ListProductsOutput>
        $id: {
          retry: {
            mutate: (input: { $id: string }) => Promise<QueuedOutput>
          }
          preview: {
            query: (input: { $id: string }) => Promise<PreviewOutput>
          }
          sync: {
            mutate: (input: { $id: string }) => Promise<QueuedOutput>
          }
          freshSync: {
            mutate: (input: FreshSyncInput) => Promise<FreshSyncOutput>
          }
          delete: {
            mutate: (input: DeleteProductInput) => Promise<DeleteProductOutput>
          }
        }
      }
      byProduct: {
        $productId: {
          query: (input: { $productId: string }) => Promise<ByProductOutput>
        }
      }
      pull: { mutate: (input?: object) => Promise<StartedOutput> }
      syncUnsynced: { mutate: (input?: object) => Promise<QueuedOutput> }
      syncAll: { mutate: (input?: object) => Promise<QueuedOutput> }
      syncPrices: { mutate: (input?: object) => Promise<StartedOutput> }
      syncManual: { mutate: (input: { handles: string[] }) => Promise<ManualSyncOutput> }
      settings: {
        query: () => Promise<SettingsOutput>
        mutate: (input: ShopifySyncSettings) => Promise<SettingsOutput>
        jobs: { $key: { run: { mutate: (input: { $key: JobKey }) => Promise<{ requested: true }> } } }
        webhooks: {
          query: () => Promise<WebhooksOutput>
          mutate: (input?: object) => Promise<{ message: string }>
          remove: { mutate: (input: { id: string }) => Promise<{ removed: true }> }
        }
      }
      logs: { query: (input?: ListLogsInput) => Promise<ListLogsOutput> }
      runs: {
        query: () => Promise<RunsOutput>
        $id: {
          resume: { mutate: (input: { $id: string }) => Promise<{ resumed: true }> }
          cancel: { mutate: (input: { $id: string }) => Promise<{ cancelled: true }> }
        }
      }
    }
  }
}

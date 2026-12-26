import { z } from "@medusajs/framework/zod"
import {
  DEFAULT_AUTO_RESUME_MAX,
  DEFAULT_AUTO_RESUME_SCHEDULE,
  DEFAULT_BATCH_SIZE,
  DEFAULT_LOG_PURGE_SCHEDULE,
  DEFAULT_LOG_RETENTION_DAYS,
  DEFAULT_RECONCILE_SCHEDULE,
  DEFAULT_STUCK_MINUTES,
  DEFAULT_WEBHOOK_CHECK_SCHEDULE,
  WEBHOOK_PATH,
} from "./constants"
import { isValidTimeZone, parseCron, serverTimeZone } from "./cron"
import type { ShopifySyncOptions } from "./types"

export const JOB_KEYS = ["reconcile", "purge", "auto_resume", "webhooks"] as const
export type JobKey = (typeof JOB_KEYS)[number]

export const isJobKey = (value: string | undefined): value is JobKey =>
  JOB_KEYS.some((key) => key === value)

const LOCAL_HOST = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)|\.local$/i

/**
 * "https://api.shop.com/" or "https://api.shop.com/hooks/shopify" -> "https://api.shop.com".
 * Null when Shopify could not reach it (not https, or a local address).
 */
export function toPublicBaseUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null
  try {
    const url = new URL(value.trim())
    const isPublic = url.protocol === "https:" && !LOCAL_HOST.test(url.hostname)
    if (!isPublic) return null
    const path = url.pathname.replace(/\/+$/, "")
    const base = path.endsWith(WEBHOOK_PATH) ? path.slice(0, -WEBHOOK_PATH.length) : path
    return `${url.origin}${base}`
  } catch {
    return null // not a URL
  }
}

const Schedule = z.string().superRefine((value, ctx) => {
  try {
    parseCron(value)
  } catch (error) {
    ctx.addIssue({ code: "custom", message: error instanceof Error ? error.message : "Invalid schedule" })
  }
})

const JobSettings = z.object({ enabled: z.boolean(), schedule: Schedule })

const PublicUrl = z
  .string()
  .nullable()
  .transform((value, ctx) => {
    if (!value?.trim()) return null
    const url = toPublicBaseUrl(value)
    if (!url) {
      ctx.addIssue({
        code: "custom",
        message: "The public API URL must start with https:// and be reachable from the internet (not localhost)",
      })
      return z.NEVER
    }
    return url
  })

/** Everything that can be changed in Admin -> Shopify Sync -> Settings. */
export const SettingsSchema = z.object({
  timezone: z.string().refine(isValidTimeZone, "Unknown time zone. Use a name like Asia/Kolkata"),
  jobs: z.object({
    reconcile: JobSettings,
    purge: JobSettings,
    auto_resume: JobSettings,
    webhooks: JobSettings,
  }),
  webhook_base_url: PublicUrl,
  batch_size: z.number().int().min(1).max(500),
  log_retention_days: z.number().int().min(1).max(3650),
  reconcile_deletes: z.boolean(),
  stuck_minutes: z.number().int().min(1).max(1440),
  auto_resume_max: z.number().int().min(1).max(100),
})

export type ShopifySyncSettings = z.infer<typeof SettingsSchema>

export type JobState = {
  last_run_at: string | null
  status: "running" | "success" | "failed" | null
  message: string | null
  /** "Run now" was pressed: the next tick (within a minute) runs the job. */
  run_requested: boolean
}

export const EMPTY_JOB_STATE: JobState = {
  last_run_at: null,
  status: null,
  message: null,
  run_requested: false,
}

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value > 0 ? value : fallback
}

/** Plugin options / env values: used until settings are saved in the admin. */
export function defaultSettings(options: ShopifySyncOptions): ShopifySyncSettings {
  return {
    timezone: serverTimeZone(),
    jobs: {
      reconcile: { enabled: true, schedule: options.reconcileSchedule ?? DEFAULT_RECONCILE_SCHEDULE },
      purge: { enabled: true, schedule: options.logPurgeSchedule ?? DEFAULT_LOG_PURGE_SCHEDULE },
      auto_resume: {
        enabled: process.env.SHOPIFY_SYNC_AUTO_RESUME === "true",
        schedule: options.autoResumeSchedule ?? DEFAULT_AUTO_RESUME_SCHEDULE,
      },
      webhooks: { enabled: true, schedule: DEFAULT_WEBHOOK_CHECK_SCHEDULE },
    },
    webhook_base_url: toPublicBaseUrl(
      options.webhookBaseUrl ??
        process.env.SHOPIFY_WEBHOOK_BASE_URL ??
        process.env.MEDUSA_BACKEND_URL ??
        process.env.MERCUR_BACKEND_URL
    ),
    batch_size: options.batchSize ?? DEFAULT_BATCH_SIZE,
    log_retention_days: options.logRetentionDays ?? DEFAULT_LOG_RETENTION_DAYS,
    reconcile_deletes: options.reconcileDeletes ?? false,
    stuck_minutes: envInt("SHOPIFY_SYNC_STUCK_MINUTES", DEFAULT_STUCK_MINUTES),
    auto_resume_max: envInt("SHOPIFY_SYNC_AUTO_RESUME_MAX", DEFAULT_AUTO_RESUME_MAX),
  }
}

/** Saved settings over the defaults, so a setting added in a later version gets its default. */
export function mergeSettings(
  defaults: ShopifySyncSettings,
  saved: Partial<ShopifySyncSettings> | null
): ShopifySyncSettings {
  if (!saved) return defaults
  return { ...defaults, ...saved, jobs: { ...defaults.jobs, ...saved.jobs } }
}

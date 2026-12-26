import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"
import { SHOPIFY_SYNC_MODULE } from "./constants"
import { hadRunBetween } from "./cron"
import { formatError } from "./errors"
import type { JobKey, JobState, ShopifySyncSettings } from "./settings"

/** Medusa cron of every plugin job. The real schedule is read from the settings on each tick. */
export const EVERY_MINUTE = "* * * * *"

/** A run missed while the server was down (e.g. a deploy at 02:00) is still done within this time. */
const CATCH_UP_MS = 60 * 60_000
/** A job that never ran has no last run to catch up from: only look at the last moments. */
const FIRST_RUN_WINDOW_MS = 2 * 60_000

const running = new Set<JobKey>()
const ranSinceBoot = new Set<JobKey>()

type Task = (settings: ShopifySyncSettings) => Promise<string>

export function isDue(args: {
  settings: ShopifySyncSettings
  settingsSavedAt: Date | null
  key: JobKey
  state: JobState
  now: Date
}): boolean {
  const { settings, settingsSavedAt, key, state, now } = args
  const { schedule } = settings.jobs[key]
  const lastRun = state.last_run_at
    ? new Date(state.last_run_at).getTime()
    : now.getTime() - FIRST_RUN_WINDOW_MS
  // Never older than the last save: a new schedule must not "catch up" a time from before it existed.
  const after = Math.max(lastRun, settingsSavedAt?.getTime() ?? 0, now.getTime() - CATCH_UP_MS)
  return hadRunBetween(schedule, settings.timezone, new Date(after), now)
}

/**
 * Called every minute by each job file. Runs `task` when its saved schedule says so, when
 * "Run now" was pressed, or (with `runOnBoot`) on the first tick after the server started.
 * The text returned by `task` is shown as the last result in the settings page.
 */
export async function runScheduledJob(
  container: MedusaContainer,
  key: JobKey,
  task: Task,
  { runOnBoot = false }: { runOnBoot?: boolean } = {}
): Promise<void> {
  if (running.has(key)) return

  running.add(key)
  try {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const { settings, saved_at } = await service.getSettingsRecord()
    const state = await service.getJobState(key)
    const now = new Date()

    const isBootRun = runOnBoot && !ranSinceBoot.has(key)
    const isScheduled =
      settings.jobs[key].enabled &&
      (isBootRun || isDue({ settings, settingsSavedAt: saved_at, key, state, now }))
    if (!isScheduled && !state.run_requested) return

    ranSinceBoot.add(key)
    await service.saveJobState(key, {
      last_run_at: now.toISOString(),
      status: "running",
      message: null,
      run_requested: false,
    })

    try {
      const message = await task(settings)
      await service.saveJobState(key, { status: "success", message })
    } catch (error) {
      const message = formatError(error)
      await service.saveJobState(key, { status: "failed", message })
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .error(`Shopify sync job "${key}" failed: ${message}`)
    }
  } finally {
    running.delete(key)
  }
}

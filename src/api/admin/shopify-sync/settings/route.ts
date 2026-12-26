import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../lib/constants"
import { nextRun } from "../../../../lib/cron"
import { JOB_KEYS, SettingsSchema } from "../../../../lib/settings"
import type { ShopifySyncModuleService } from "../../../../modules/shopify-sync"

async function describeSettings(container: MedusaContainer) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const { settings } = await service.getSettingsRecord()
  const now = new Date()
  const jobs = await Promise.all(
    JOB_KEYS.map(async (key) => {
      const { enabled, schedule } = settings.jobs[key]
      return {
        key,
        ...(await service.getJobState(key)),
        next_run_at: enabled ? nextRun(schedule, settings.timezone, now) : null,
      }
    })
  )
  return { settings, jobs }
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json(await describeSettings(req.scope))
}

/** Saves all settings. They apply right away, without a restart. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const parsed = SettingsSchema.safeParse(req.body)
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
  }

  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  await service.saveSettings(parsed.data)
  res.json(await describeSettings(req.scope))
}

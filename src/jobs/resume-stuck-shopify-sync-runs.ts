import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { DEFAULT_AUTO_RESUME_SCHEDULE, SHOPIFY_SYNC_MODULE } from "../lib/constants"
import { formatError } from "../lib/errors"
import { autoResumeEnabled, autoResumeMax, isStuck, resumeRun } from "../lib/run"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

/**
 * Optional safety net, OFF by default. Set SHOPIFY_SYNC_AUTO_RESUME=true to let the server
 * resume a stuck run by itself (at most SHOPIFY_SYNC_AUTO_RESUME_MAX times per run, default 3;
 * after that the run waits for a manual Resume).
 */
export default async function resumeStuckShopifySyncRuns(container: MedusaContainer) {
  if (!autoResumeEnabled()) return

  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const run = await service.findActiveRun()
  if (!run || !isStuck(run) || run.resumes >= autoResumeMax()) return

  try {
    await resumeRun(container, run.id)
    logger.warn(`Shopify sync run ${run.id} was stuck: auto-resumed (${run.resumes + 1}/${autoResumeMax()})`)
  } catch (error) {
    logger.error(`Shopify sync run ${run.id}: auto-resume failed: ${formatError(error)}`)
  }
}

export const config = {
  name: "resume-stuck-shopify-sync-runs",
  schedule: process.env.SHOPIFY_AUTO_RESUME_SCHEDULE ?? DEFAULT_AUTO_RESUME_SCHEDULE,
}

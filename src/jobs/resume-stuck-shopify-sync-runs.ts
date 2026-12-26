import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../lib/constants"
import { isStuck, resumeRun } from "../lib/run"
import { EVERY_MINUTE, runScheduledJob } from "../lib/scheduled-job"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

/**
 * Optional safety net, OFF by default. Turn it on in the settings (or SHOPIFY_SYNC_AUTO_RESUME=true)
 * to let the server resume a stuck run by itself, at most `auto_resume_max` times per run;
 * after that the run waits for a manual Resume.
 */
export default async function resumeStuckShopifySyncRuns(container: MedusaContainer) {
  await runScheduledJob(container, "auto_resume", async ({ stuck_minutes, auto_resume_max }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const run = await service.findActiveRun()
    if (!run || !isStuck(run, stuck_minutes)) return "No stuck run"
    if (run.resumes >= auto_resume_max) return `Run is stuck but was already resumed ${run.resumes} times`

    await resumeRun(container, run.id)
    const message = `Resumed a stuck run (${run.resumes + 1}/${auto_resume_max})`
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Shopify sync run ${run.id}: ${message}`)
    return message
  })
}

export const config = {
  name: "resume-stuck-shopify-sync-runs",
  schedule: EVERY_MINUTE,
}

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../lib/constants"
import { EVERY_MINUTE, runScheduledJob } from "../lib/scheduled-job"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

/** Daily by default (Settings): drops webhook / sync log rows older than the retention period. */
export default async function purgeShopifySyncLogs(container: MedusaContainer) {
  await runScheduledJob(container, "purge", async ({ log_retention_days: days }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const removed = await service.purgeLogs(days)
    if (removed) {
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .info(`Shopify sync: purged ${removed} log rows older than ${days} days`)
    }
    return `${removed} log rows removed`
  })
}

export const config = {
  name: "purge-shopify-sync-logs",
  schedule: EVERY_MINUTE,
}

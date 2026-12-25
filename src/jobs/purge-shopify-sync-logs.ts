import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { DEFAULT_LOG_PURGE_SCHEDULE, DEFAULT_LOG_RETENTION_DAYS, SHOPIFY_SYNC_MODULE } from "../lib/constants"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

/** Daily: drops webhook / sync log rows older than the retention period. */
export default async function purgeShopifySyncLogs(container: MedusaContainer) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const days = service.getOptions().logRetentionDays ?? DEFAULT_LOG_RETENTION_DAYS
  const removed = await service.purgeLogs(days)
  if (removed) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .info(`Shopify sync: purged ${removed} log rows older than ${days} days`)
  }
}

export const config = {
  name: "purge-shopify-sync-logs",
  schedule: process.env.SHOPIFY_LOG_PURGE_SCHEDULE ?? DEFAULT_LOG_PURGE_SCHEDULE,
}

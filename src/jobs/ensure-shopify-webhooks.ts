import type { MedusaContainer } from "@medusajs/framework/types"
import { SHOPIFY_SYNC_MODULE } from "../lib/constants"
import { EVERY_MINUTE, runScheduledJob } from "../lib/scheduled-job"
import { ShopifyClient } from "../lib/shopify/client"
import { ensureWebhooks } from "../lib/shopify/webhook-subscriptions"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

/**
 * Creates the product webhooks in Shopify: within a minute of server start, then hourly.
 * The hourly check matters because Shopify removes a webhook after repeated failed deliveries.
 */
export default async function ensureShopifyWebhooks(container: MedusaContainer) {
  await runScheduledJob(
    container,
    "webhooks",
    async (settings) => {
      if (!settings.webhook_base_url) return "Skipped: no public API URL is set"
      const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
      return ensureWebhooks(new ShopifyClient(service.getOptions()), settings.webhook_base_url)
    },
    { runOnBoot: true }
  )
}

export const config = { name: "ensure-shopify-webhooks", schedule: EVERY_MINUTE }

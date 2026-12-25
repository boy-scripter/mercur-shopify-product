import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { SHOPIFY_SYNC_MODULE, ShopifySyncEvents } from "../lib/constants"
import { formatError } from "../lib/errors"
import { ShopifyClient } from "../lib/shopify/client"
import { createLog, updateLog } from "../lib/sync-log"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

/** Pull Products: store every Shopify product as a sync row. Nothing is created in the catalog yet. */
export default async function shopifyPullHandler({ container }: SubscriberArgs) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const client = new ShopifyClient(service.getOptions())
  const started = Date.now()
  const log = await createLog(container, {
    source: "pull",
    status: "processing",
    message: "Pulling products from Shopify",
    attempts: 1,
  })

  let count = 0
  try {
    for await (const product of client.listProducts()) {
      await service.upsertFromPull(product)
      count++
    }
    await updateLog(container, log?.id, {
      status: "success",
      message: `Pulled ${count} products`,
      duration_ms: Date.now() - started,
      metadata: { count },
    })
  } catch (error) {
    await updateLog(container, log?.id, {
      status: "failed",
      message: `Pull stopped after ${count} products`,
      error: formatError(error),
      duration_ms: Date.now() - started,
      metadata: { count },
    })
    throw error
  }
}

export const config: SubscriberConfig = { event: ShopifySyncEvents.PULL }

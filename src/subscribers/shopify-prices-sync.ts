import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE, ShopifySyncEvents } from "../lib/constants"
import { formatError } from "../lib/errors"
import { runExclusive, yieldToEventLoop } from "../lib/queue"
import { ShopifyClient } from "../lib/shopify/client"
import { createLog, updateLog } from "../lib/sync-log"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"
import { syncShopifyPricesWorkflow } from "../workflows"

const MAX_ERROR_LENGTH = 4000

/** Sync Prices Only: read live prices from Shopify and reprice every vendor offer. */
export default async function shopifyPricesSyncHandler({ container }: SubscriberArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const client = new ShopifyClient(service.getOptions())
  const started = Date.now()
  const log = await createLog(container, {
    source: "prices",
    status: "processing",
    message: "Repricing vendor offers from Shopify",
    attempts: 1,
  })

  let ok = 0
  const failures: string[] = []
  try {
    for await (const product of client.listProducts()) {
      try {
        await runExclusive(() =>
          syncShopifyPricesWorkflow(container).run({
            input: {
              shopify_product_id: product.id,
              variants: product.variants.map(({ id, sku, price }) => ({ id, sku, price })),
            },
          })
        )
        ok++
      } catch (error) {
        const message = formatError(error)
        failures.push(`${product.handle}: ${message}`)
        logger.error(`Shopify price sync failed for product ${product.id}: ${message}`)
      }
      await yieldToEventLoop()
    }
    await updateLog(container, log?.id, {
      status: failures.length ? "failed" : "success",
      message: `${ok} repriced, ${failures.length} failed`,
      error: failures.length ? failures.join("\n").slice(0, MAX_ERROR_LENGTH) : null,
      duration_ms: Date.now() - started,
      metadata: { ok, failed: failures.length },
    })
  } catch (error) {
    await updateLog(container, log?.id, {
      status: "failed",
      message: `Price sync stopped after ${ok} products`,
      error: formatError(error),
      duration_ms: Date.now() - started,
    })
    throw error
  }
}

export const config: SubscriberConfig = { event: ShopifySyncEvents.PRICES_SYNC }

import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE, ShopifySyncEvents } from "../lib/constants"
import type { BatchItem } from "../lib/enqueue"
import { formatError } from "../lib/errors"
import { runExclusive, yieldToEventLoop } from "../lib/queue"
import { createLog, updateLog } from "../lib/sync-log"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"
import { deleteShopifyProductWorkflow, syncShopifyProductWorkflow } from "../workflows"

const MAX_ERROR_LENGTH = 4000

/**
 * Sync All / Sync Unsynced / Retry. Products of one batch run strictly one after another;
 * a failing product is marked `failed` (readable error on the row) and the batch continues.
 * Use Retry or Sync Unsynced to run failed rows again.
 */
export default async function shopifyProductsBatchHandler({
  event: { data },
  container,
}: SubscriberArgs<{ items: BatchItem[] }>) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const started = Date.now()

  const log = await createLog(container, {
    source: "bulk",
    status: "processing",
    message: `Batch of ${data.items.length} products`,
    attempts: 1,
    metadata: { size: data.items.length },
  })

  let ok = 0
  let skipped = 0
  const failures: string[] = []

  for (const item of data.items) {
    const row = await service.findByShopifyId(item.shopify_product_id)
    // Already handled (e.g. batch redelivered after a crash) or removed: do not repeat work.
    if (!row || row.status !== "queued") {
      skipped++
      continue
    }

    try {
      await runExclusive<unknown>(() =>
        item.action === "delete"
          ? deleteShopifyProductWorkflow(container).run({
              input: { shopify_product_id: item.shopify_product_id },
            })
          : syncShopifyProductWorkflow(container).run({
              input: { shopify_product_id: item.shopify_product_id },
            })
      )
      ok++
    } catch (error) {
      const message = formatError(error)
      await service.markFailed(item.shopify_product_id, error)
      failures.push(`${row.handle ?? item.shopify_product_id}: ${message}`)
      logger.error(`Shopify sync failed for product ${item.shopify_product_id}: ${message}`)
    }
    await yieldToEventLoop()
  }

  await updateLog(container, log?.id, {
    status: failures.length ? "failed" : "success",
    message: `${ok} synced, ${failures.length} failed, ${skipped} skipped`,
    error: failures.length ? failures.join("\n").slice(0, MAX_ERROR_LENGTH) : null,
    duration_ms: Date.now() - started,
    metadata: { size: data.items.length, ok, failed: failures.length, skipped },
  })
}

export const config: SubscriberConfig = { event: ShopifySyncEvents.PRODUCTS_BATCH }

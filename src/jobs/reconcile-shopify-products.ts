import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../lib/constants"
import { enqueueRows } from "../lib/enqueue"
import { formatError } from "../lib/errors"
import { EVERY_MINUTE, runScheduledJob } from "../lib/scheduled-job"
import { ShopifyClient } from "../lib/shopify/client"
import { createLog, updateLog } from "../lib/sync-log"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

const MAX_ERROR_LENGTH = 4000

type QueuedRow = { id: string; shopify_product_id: string; pending_action: "sync" | "delete" }

/** Nightly by default; time and on/off are set in Admin -> Shopify Sync -> Settings. */
export default async function reconcileShopifyProducts(container: MedusaContainer) {
  await runScheduledJob(container, "reconcile", (settings) =>
    reconcile(container, settings.reconcile_deletes)
  )
}

/**
 * Walks the whole Shopify catalog and queues any product whose stored
 * payload is missing (new product, missed `products/create`) or out of date
 * (missed `products/update`). This catches webhook deliveries that never arrived.
 *
 * Deleted products (rows we hold that no longer exist on Shopify) are only
 * queued for deletion when the `reconcile_deletes` setting is on; otherwise they are counted and reported in the log row.
 */
async function reconcile(container: MedusaContainer, deleteEnabled: boolean): Promise<string> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const client = new ShopifyClient(service.getOptions())
  const started = Date.now()
  const log = await createLog(container, {
    source: "reconcile",
    status: "processing",
    message: "Reconciling products from Shopify",
    attempts: 1,
  })

  const toQueue: QueuedRow[] = []
  const seen = new Set<string>()
  let changed = 0
  let unchanged = 0
  let queuedDeletes = 0

  try {
    for await (const product of client.listProducts()) {
      seen.add(product.id)
      const { row, changed: isChanged } = await service.upsertFromReconcile(product)
      if (isChanged) changed++
      else unchanged++
      // Already-queued rows are only refreshed (payload + no extra event): the running job will use the new payload.
      if (isChanged && row.status !== "queued") {
        toQueue.push({ id: row.id, shopify_product_id: product.id, pending_action: "sync" })
      }
    }

    // Rows still pending/synced/failed whose product is gone from Shopify: deleted there.
    const rows = await service.listShopifyProductSyncs(
      { status: ["pending", "synced", "failed"] },
      { take: null, select: ["id", "shopify_product_id", "status", "pending_action"] }
    )
    const missing = rows.filter((row) => !seen.has(row.shopify_product_id))
    if (deleteEnabled) {
      for (const row of missing) {
        await service.updateShopifyProductSyncs({
          id: row.id,
          status: "queued",
          pending_action: "delete",
        })
        toQueue.push({
          id: row.id,
          shopify_product_id: row.shopify_product_id,
          pending_action: "delete",
        })
        queuedDeletes++
      }
    }

    const queued = await enqueueRows(container, toQueue)
    const message =
      `${changed} changed, ${unchanged} unchanged, ${missing.length} missing, ${queued} queued` +
      (queuedDeletes ? ` (${queuedDeletes} queued for delete)` : deleteEnabled ? "" : " (deletes disabled)")
    await updateLog(container, log?.id, {
      status: "success",
      message,
      duration_ms: Date.now() - started,
      metadata: {
        changed,
        unchanged,
        missing: missing.length,
        queuedDeletes,
        queued,
        deleteEnabled,
      },
    })
    if (changed || queuedDeletes) {
      logger.info(
        `Shopify reconcile: ${changed} changed, ${queued} queued, ${queuedDeletes} deleted, ${unchanged} unchanged`
      )
    }
    return message
  } catch (error) {
    await updateLog(container, log?.id, {
      status: "failed",
      message: `Reconcile stopped after ${changed} products`,
      error: formatError(error),
      duration_ms: Date.now() - started,
      metadata: { changed, unchanged },
    })
    throw error
  }
}

export const config = {
  name: "reconcile-shopify-products",
  schedule: EVERY_MINUTE,
}

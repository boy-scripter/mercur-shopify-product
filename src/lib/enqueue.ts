import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  DEFAULT_BATCH_SIZE,
  EVENT_ATTEMPTS,
  SHOPIFY_SYNC_MODULE,
  ShopifySyncEvents,
  SyncAction,
} from "./constants"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

/** Rows are marked `queued` in chunks of this size (one DB update per chunk). */
const MARK_CHUNK = 500

type Row = { id: string; shopify_product_id: string; pending_action: SyncAction }

export type BatchItem = { shopify_product_id: string; action: SyncAction }

/**
 * Marks rows `queued` and emits one event per batch of SHOPIFY_SYNC_BATCH_SIZE products.
 * The batch subscriber processes its products one by one (concurrency 1), so a
 * 5000-product Sync All is 250 small jobs instead of 5000 simultaneous workflows.
 */
export async function enqueueRows(container: MedusaContainer, rows: Row[]) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const eventBus = container.resolve(Modules.EVENT_BUS)
  const batchSize = service.getOptions().batchSize ?? DEFAULT_BATCH_SIZE

  for (let i = 0; i < rows.length; i += MARK_CHUNK) {
    const chunk = rows.slice(i, i + MARK_CHUNK)
    await service.markQueued(chunk.map((r) => r.id))

    const events: { name: string; data: { items: BatchItem[] } }[] = []
    for (let j = 0; j < chunk.length; j += batchSize) {
      events.push({
        name: ShopifySyncEvents.PRODUCTS_BATCH,
        data: {
          items: chunk.slice(j, j + batchSize).map((r) => ({
            shopify_product_id: r.shopify_product_id,
            action: r.pending_action,
          })),
        },
      })
    }
    await eventBus.emit(events, { attempts: EVENT_ATTEMPTS })
  }
  return rows.length
}

export async function emitEvent(
  container: MedusaContainer,
  name: string,
  data: Record<string, unknown> = {}
) {
  await container.resolve(Modules.EVENT_BUS).emit({ name, data })
}

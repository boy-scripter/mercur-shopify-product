import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { SHOPIFY_SYNC_MODULE, ShopifySyncEvents } from "../lib/constants"
import { formatError } from "../lib/errors"
import { runExclusive } from "../lib/queue"
import { startLogAttempt, updateLog } from "../lib/sync-log"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"
import { syncShopifyProductWorkflow } from "../workflows"

/** Single product sync (webhook create/update). Bulk actions use the batch subscriber. */
export default async function shopifyProductSyncHandler({
  event: { data },
  container,
}: SubscriberArgs<{ shopify_product_id: string; log_id?: string }>) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const started = Date.now()
  await startLogAttempt(container, data.log_id)

  try {
    const { result } = await runExclusive(() =>
      syncShopifyProductWorkflow(container).run({
        input: { shopify_product_id: data.shopify_product_id },
      })
    )
    const deletedNote =
      result && (result.variants_deleted || result.variants_skipped)
        ? `; variants deleted ${result.variants_deleted}, skipped (in carts/orders) ${result.variants_skipped}`
        : ""
    await updateLog(container, data.log_id, {
      status: "success",
      message: result?.product_id ? `Synced to product ${result.product_id}${deletedNote}` : "Synced",
      error: null,
      duration_ms: Date.now() - started,
    })
  } catch (error) {
    await service.markFailed(data.shopify_product_id, error)
    await updateLog(container, data.log_id, {
      status: "failed",
      message: "Sync failed",
      error: formatError(error),
      duration_ms: Date.now() - started,
    })
    throw error // lets the event bus retry delivery
  }
}

export const config: SubscriberConfig = { event: ShopifySyncEvents.PRODUCT_SYNC }

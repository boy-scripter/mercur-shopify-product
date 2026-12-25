import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { SHOPIFY_SYNC_MODULE, ShopifySyncEvents } from "../lib/constants"
import { formatError } from "../lib/errors"
import { runExclusive } from "../lib/queue"
import { startLogAttempt, updateLog } from "../lib/sync-log"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"
import { deleteShopifyProductWorkflow } from "../workflows"

export default async function shopifyProductDeleteHandler({
  event: { data },
  container,
}: SubscriberArgs<{ shopify_product_id: string; log_id?: string }>) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const started = Date.now()
  await startLogAttempt(container, data.log_id)

  try {
    await runExclusive(() =>
      deleteShopifyProductWorkflow(container).run({
        input: { shopify_product_id: data.shopify_product_id },
      })
    )
    await updateLog(container, data.log_id, {
      status: "success",
      message: "Offers removed, master product unpublished",
      error: null,
      duration_ms: Date.now() - started,
    })
  } catch (error) {
    await service.markFailed(data.shopify_product_id, error)
    await updateLog(container, data.log_id, {
      status: "failed",
      message: "Delete failed",
      error: formatError(error),
      duration_ms: Date.now() - started,
    })
    throw error
  }
}

export const config: SubscriberConfig = { event: ShopifySyncEvents.PRODUCT_DELETE }

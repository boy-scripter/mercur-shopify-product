import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../../../lib/constants"
import { enqueueRows } from "../../../../../../lib/enqueue"
import type { ShopifySyncModuleService } from "../../../../../../modules/shopify-sync"

/**
 * Queue one row for sync (stored payload, the same one the preview diffs).
 * Used by the preview modal and the product-page widget.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const row = await service.retrieveShopifyProductSync(req.params.id)

  if (row.status === "deleted") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Deleted products cannot be re-synced; import them again with Pull Products"
    )
  }
  res.status(202).json({ queued: await enqueueRows(req.scope, [row]) })
}

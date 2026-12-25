import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../../../lib/constants"
import { enqueueRows } from "../../../../../../lib/enqueue"
import type { ShopifySyncModuleService } from "../../../../../../modules/shopify-sync"

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const row = await service.retrieveShopifyProductSync(req.params.id)

  if (row.status !== "failed") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only failed products can be retried")
  }
  res.status(202).json({ queued: await enqueueRows(req.scope, [row]) })
}

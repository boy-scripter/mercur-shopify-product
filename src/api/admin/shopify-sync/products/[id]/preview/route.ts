import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SHOPIFY_SYNC_MODULE } from "../../../../../../lib/constants"
import { buildPreview } from "../../../../../../lib/preview"
import type { ShopifySyncModuleService } from "../../../../../../modules/shopify-sync"

/** Dry-run: what a sync of this row would create / update / delete. Writes nothing. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const row = await service.retrieveShopifyProductSync(req.params.id)
  res.json(await buildPreview(req.scope, row, service.getOptions()))
}

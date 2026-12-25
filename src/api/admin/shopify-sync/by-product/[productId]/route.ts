import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SHOPIFY_SYNC_MODULE } from "../../../../../lib/constants"
import type { ShopifySyncModuleService } from "../../../../../modules/shopify-sync"

/** Find the sync row for a Mercur product (used by the product-page widget). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const [row] = await service.listShopifyProductSyncs(
    { product_id: req.params.productId },
    {
      take: 1,
      order: { updated_at: "DESC" },
      select: [
        "id",
        "shopify_product_id",
        "product_id",
        "title",
        "handle",
        "status",
        "pending_action",
        "attempts",
        "last_error",
        "synced_at",
        "updated_at",
      ],
    }
  )
  res.json({ row: row ?? null })
}

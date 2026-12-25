import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { SHOPIFY_SYNC_MODULE, SYNC_STATUSES } from "../../../../lib/constants"
import type { ShopifySyncModuleService } from "../../../../modules/shopify-sync"

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.enum(SYNC_STATUSES).optional(),
})

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { limit, offset, status } = ListQuery.parse(req.query)
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)

  const [rows, count] = await service.listAndCountShopifyProductSyncs(status ? { status } : {}, {
    take: limit,
    skip: offset,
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
  })

  res.json({ products: rows, count, limit, offset, counts: await service.countByStatus() })
}

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { LOG_SOURCES, LOG_STATUSES, SHOPIFY_SYNC_MODULE } from "../../../../lib/constants"
import type { ShopifySyncModuleService } from "../../../../modules/shopify-sync"

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  status: z.enum(LOG_STATUSES).optional(),
  source: z.enum(LOG_SOURCES).optional(),
  /** Matches handle, Shopify product id or webhook id. */
  q: z.string().trim().max(100).optional(),
})

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { limit, offset, status, source, q } = ListQuery.parse(req.query)
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)

  const filters: Record<string, unknown> = {}
  if (status) filters.status = status
  if (source) filters.source = source
  if (q) {
    const like = { $ilike: `%${q}%` }
    filters.$or = [{ handle: like }, { shopify_product_id: like }, { webhook_id: like }]
  }

  const [logs, count] = await service.listAndCountShopifySyncLogs(filters as any, {
    take: limit,
    skip: offset,
    order: { created_at: "DESC" },
  })

  res.json({ logs, count, limit, offset })
}

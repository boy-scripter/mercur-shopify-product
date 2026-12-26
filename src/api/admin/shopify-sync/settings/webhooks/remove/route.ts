import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../../../lib/constants"
import { formatError } from "../../../../../../lib/errors"
import { ShopifyClient } from "../../../../../../lib/shopify/client"
import type { ShopifySyncModuleService } from "../../../../../../modules/shopify-sync"

const Body = z.object({ id: z.string().startsWith("gid://shopify/WebhookSubscription/") })

/** Removes one webhook from Shopify (e.g. one that still points to an old domain). */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const parsed = Body.safeParse(req.body)
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid webhook id")

  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  try {
    await new ShopifyClient(service.getOptions()).deleteWebhook(parsed.data.id)
  } catch (error) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, formatError(error))
  }
  res.json({ removed: true })
}

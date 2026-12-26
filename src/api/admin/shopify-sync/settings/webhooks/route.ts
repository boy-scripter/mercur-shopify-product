import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../../../../lib/constants"
import { formatError } from "../../../../../lib/errors"
import { ShopifyClient } from "../../../../../lib/shopify/client"
import { ensureWebhooks, getWebhookOverview } from "../../../../../lib/shopify/webhook-subscriptions"
import type { ShopifySyncModuleService } from "../../../../../modules/shopify-sync"

async function setup(container: MedusaContainer) {
  const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const { settings } = await service.getSettingsRecord()
  return { client: new ShopifyClient(service.getOptions()), baseUrl: settings.webhook_base_url }
}

/** Shopify's own error text must reach the admin; a plain Error would become "unknown error". */
const toUserError = (error: unknown) =>
  new MedusaError(MedusaError.Types.INVALID_DATA, formatError(error))

/** Live status from Shopify. Also works as a connection test for the domain and credentials. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { client, baseUrl } = await setup(req.scope)
  try {
    res.json(await getWebhookOverview(client, baseUrl))
  } catch (error) {
    throw toUserError(error)
  }
}

/** Creates the missing webhooks now. */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const { client, baseUrl } = await setup(req.scope)
  try {
    res.json({ message: await ensureWebhooks(client, baseUrl) })
  } catch (error) {
    throw toUserError(error)
  }
}

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { EVENT_ATTEMPTS, SHOPIFY_SYNC_MODULE, ShopifySyncEvents } from "../../../lib/constants"
import { formatError } from "../../../lib/errors"
import { normalizeWebhookProduct, toNumericId } from "../../../lib/shopify/normalize"
import { isValidShopifyWebhook } from "../../../lib/shopify/webhook"
import { createLog, updateLog } from "../../../lib/sync-log"
import type { SyncLogRecord } from "../../../lib/types"
import type { ShopifySyncModuleService } from "../../../modules/shopify-sync"

// Public endpoint: Shopify cannot send a Mercur session. The HMAC is the authentication.
export const AUTHENTICATE = false

const header = (req: MedusaRequest, name: string): string | null => {
  const value = req.headers[name]
  return (Array.isArray(value) ? value[0] : value) ?? null
}

const isUniqueViolation = (error: unknown) =>
  /duplicate key|unique constraint|23505/i.test(
    `${(error as { code?: string })?.code ?? ""} ${(error as Error)?.message ?? ""}`
  )

// A delivery in one of these states never reached the queue, so Shopify's redelivery must be processed.
const REPROCESSABLE = ["received", "error"]

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
  const { webhookSecret, clientSecret } = service.getOptions()
  // Webhooks created by the plugin are signed with the client secret; ones created by hand
  // in the Shopify admin are signed with the store's own webhook secret. Accept both.
  const secrets = [webhookSecret, clientSecret].filter((secret): secret is string => !!secret)

  const topic = header(req, "x-shopify-topic")
  const webhookId = header(req, "x-shopify-webhook-id")
  const base = {
    source: "webhook" as const,
    topic,
    url: req.originalUrl,
    shop_domain: header(req, "x-shopify-shop-domain"),
    metadata: {
      api_version: header(req, "x-shopify-api-version"),
      triggered_at: header(req, "x-shopify-triggered-at"),
      event_id: header(req, "x-shopify-event-id"),
    },
  }

  const rawBody = (req as MedusaRequest & { rawBody?: Buffer }).rawBody
  const signature = header(req, "x-shopify-hmac-sha256") ?? undefined
  const isSigned = secrets.some((secret) => isValidShopifyWebhook(rawBody, signature, secret))
  if (!isSigned) {
    // No webhook_id stored: a valid redelivery must not be treated as a duplicate of this one.
    await createLog(req.scope, {
      ...base,
      status: "rejected",
      message: "Invalid webhook signature (HMAC mismatch): check SHOPIFY_CLIENT_SECRET / SHOPIFY_WEBHOOK_SECRET",
    })
    return res.status(401).json({ message: "Invalid webhook signature" })
  }

  // Idempotency: Shopify redelivers with the same X-Shopify-Webhook-Id.
  let log: SyncLogRecord | null = null
  if (webhookId) {
    const existing = await service.findLogByWebhookId(webhookId)
    if (existing && !REPROCESSABLE.includes(existing.status)) {
      await service.bumpDuplicate(existing)
      return res.sendStatus(200)
    }
    if (existing) {
      await service.updateLog(existing.id, { status: "received", error: null, message: "Redelivered" })
      log = existing
    }
  }
  if (!log) {
    try {
      log = await service.createLog({ ...base, webhook_id: webhookId, status: "received" })
    } catch (error) {
      if (webhookId && isUniqueViolation(error)) return res.sendStatus(200) // concurrent duplicate
      throw error
    }
  }

  const eventBus = req.scope.resolve(Modules.EVENT_BUS)

  try {
    switch (topic) {
      case "products/create":
      case "products/update": {
        const product = normalizeWebhookProduct(req.body as any)
        await service.upsertFromWebhook(product)
        await eventBus.emit(
          {
            name: ShopifySyncEvents.PRODUCT_SYNC,
            data: { shopify_product_id: product.id, log_id: log.id },
          },
          { attempts: EVENT_ATTEMPTS }
        )
        await service.updateLog(log.id, {
          status: "queued",
          shopify_product_id: product.id,
          handle: product.handle,
          title: product.title,
          message: `${topic} queued for sync`,
          error: null,
        })
        break
      }
      case "products/delete": {
        const shopifyProductId = toNumericId((req.body as { id: number }).id)
        const row = await service.findByShopifyId(shopifyProductId)
        if (!row) {
          await service.updateLog(log.id, {
            status: "ignored",
            shopify_product_id: shopifyProductId,
            message: "Product was never synced, nothing to delete",
          })
          break
        }
        await service.updateShopifyProductSyncs({
          id: row.id,
          status: "queued",
          pending_action: "delete",
        })
        await eventBus.emit(
          {
            name: ShopifySyncEvents.PRODUCT_DELETE,
            data: { shopify_product_id: shopifyProductId, log_id: log.id },
          },
          { attempts: EVENT_ATTEMPTS }
        )
        await service.updateLog(log.id, {
          status: "queued",
          shopify_product_id: shopifyProductId,
          handle: row.handle,
          title: row.title,
          message: "products/delete queued",
          error: null,
        })
        break
      }
      default:
        // other topics are acknowledged and ignored
        await service.updateLog(log.id, {
          status: "ignored",
          message: `Topic "${topic ?? "unknown"}" is not handled by this plugin`,
        })
    }
  } catch (error) {
    // 500 makes Shopify redeliver; status `error` lets that redelivery through the idempotency check.
    await updateLog(req.scope, log.id, {
      status: "error",
      message: "Could not enqueue webhook",
      error: formatError(error),
    })
    throw error
  }

  return res.sendStatus(200)
}

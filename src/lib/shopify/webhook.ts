import "@shopify/shopify-api/adapters/node"
import { createHmac, timingSafeEqual } from "crypto"
import { shopifyApi, ApiVersion } from "@shopify/shopify-api"
import type { Session, Shopify } from "@shopify/shopify-api"
import type { ShopifySyncOptions } from "../types"

let cachedShopify: Shopify | null = null
let cachedKey = ""
let cachedAccessSession: Session | null = null

/** SDK instance built from Client ID + Client Secret (preferred) or legacy static token. */
export function getShopifySession(options: ShopifySyncOptions): Shopify {
  const apiVersion = (options.apiVersion ?? ApiVersion.October26) as ApiVersion
  const key = `${options.shopDomain}:${apiVersion}:${options.clientId ?? ""}`
  if (cachedShopify && cachedKey === key) return cachedShopify

  cachedKey = key
  cachedShopify = shopifyApi({
    apiKey: options.clientId ?? "unused",
    apiSecretKey: options.clientSecret ?? options.webhookSecret ?? "",
    scopes: ["read_products"],
    isEmbeddedApp: false,
    apiVersion,
    hostName: options.shopDomain,
  })
  return cachedShopify
}

/**
 * Returns a live Admin API session for this shop.
 * - If a static `accessToken` is configured, it is used directly (never expires).
 * - Otherwise exchanges Client ID/Secret via `auth.clientCredentials()`
 *   (token lives ~24h) and caches it, re-exchanging when expired/near expiry.
 */
export async function getShopifyAccessSession(
  options: ShopifySyncOptions
): Promise<Session> {
  if (options.accessToken) {
    const { Session: SessionClass } = await import("@shopify/shopify-api")
    return new SessionClass({
      id: options.shopDomain,
      shop: options.shopDomain,
      state: "",
      isOnline: false,
      accessToken: options.accessToken,
    })
  }

  if (!options.clientId || !options.clientSecret) {
    throw new Error(
      "Shopify sync: configure either clientId+clientSecret or a static accessToken"
    )
  }

  if (cachedAccessSession && !cachedAccessSession.isExpired(5 * 60 * 1000)) {
    return cachedAccessSession
  }

  const shopify = getShopifySession(options)
  const { session } = await shopify.auth.clientCredentials({ shop: options.shopDomain })
  cachedAccessSession = session
  return session
}

/** Shopify signs the raw body with HMAC-SHA256 and sends it base64-encoded. */
export function isValidShopifyWebhook(
  rawBody: Buffer | string | undefined,
  signature: string | undefined,
  secret: string
): boolean {
  if (!rawBody || !signature) return false
  const expected = createHmac("sha256", secret).update(rawBody).digest()
  const received = Buffer.from(signature, "base64")
  return received.length === expected.length && timingSafeEqual(received, expected)
}

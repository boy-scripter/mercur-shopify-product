import { WEBHOOK_PATH } from "../constants"
import type { ShopifyClient, WebhookSubscription } from "./client"

/** Topics handled by POST /hooks/shopify. */
export const WEBHOOK_TOPICS = ["PRODUCTS_CREATE", "PRODUCTS_UPDATE", "PRODUCTS_DELETE"] as const
export type WebhookTopic = (typeof WEBHOOK_TOPICS)[number]

type WebhookApi = Pick<ShopifyClient, "listWebhooks" | "createWebhook">

export type WebhookOverview = {
  /** Where Shopify should deliver. Null until a public API URL is known. */
  url: string | null
  topics: { topic: WebhookTopic; active: boolean }[]
  /** Product webhooks of this Shopify app that point somewhere else (old domain, other environment). */
  others: WebhookSubscription[]
}

export const webhookUrl = (baseUrl: string | null): string | null =>
  baseUrl ? `${baseUrl}${WEBHOOK_PATH}` : null

export async function getWebhookOverview(
  client: WebhookApi,
  baseUrl: string | null
): Promise<WebhookOverview> {
  const url = webhookUrl(baseUrl)
  const subscriptions = await client.listWebhooks(WEBHOOK_TOPICS)
  return {
    url,
    topics: WEBHOOK_TOPICS.map((topic) => ({
      topic,
      active: subscriptions.some((item) => item.topic === topic && item.uri === url),
    })),
    others: subscriptions.filter((item) => item.uri !== url),
  }
}

/**
 * Creates the missing product webhooks for our URL; safe to call any number of times.
 * Webhooks with another URL are left alone: they may belong to another environment
 * (e.g. production) that uses the same Shopify app.
 */
export async function ensureWebhooks(client: WebhookApi, baseUrl: string | null): Promise<string> {
  const { url, topics } = await getWebhookOverview(client, baseUrl)
  if (!url) throw new Error("Set the public API URL (https) in Shopify Sync settings to create webhooks")

  const missing = topics.filter((item) => !item.active)
  for (const { topic } of missing) {
    await client.createWebhook(topic, url)
  }
  return missing.length ? `Created ${missing.length} webhooks` : "All webhooks are active"
}

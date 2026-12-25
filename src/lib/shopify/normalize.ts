import type { ShopifyProduct, ShopifyVariant } from "../types"

/** Webhooks send numeric ids, GraphQL sends gid://shopify/Product/123. */
export const toNumericId = (id: string | number): string =>
  String(id).split("/").pop() as string

const toStatus = (status: string | null | undefined): ShopifyProduct["status"] => {
  const value = (status ?? "active").toLowerCase()
  return value === "draft" || value === "archived" ? value : "active"
}

/* ---------- Webhook (REST-shaped JSON) ---------- */

type WebhookProduct = {
  id: number
  title: string
  handle: string
  body_html: string | null
  status?: string
  options?: { name: string; values: string[] }[]
  variants?: {
    id: number
    title: string
    sku: string | null
    price: string
    option1: string | null
    option2: string | null
    option3: string | null
  }[]
  images?: { src: string }[]
}

export function normalizeWebhookProduct(body: WebhookProduct): ShopifyProduct {
  const options = (body.options ?? []).map((o) => ({ name: o.name, values: o.values }))

  const variants: ShopifyVariant[] = (body.variants ?? []).map((v) => {
    const values = [v.option1, v.option2, v.option3]
    const mapped: Record<string, string> = {}
    options.forEach((option, index) => {
      const value = values[index]
      if (value) mapped[option.name] = value
    })
    return {
      id: toNumericId(v.id),
      title: v.title,
      sku: v.sku?.trim() || null,
      price: v.price,
      options: mapped,
    }
  })

  return {
    id: toNumericId(body.id),
    title: body.title,
    handle: body.handle,
    body_html: body.body_html,
    status: toStatus(body.status),
    options,
    variants,
    image_urls: (body.images ?? []).map((i) => i.src),
  }
}

/* ---------- GraphQL ---------- */

export type GraphqlVariant = {
  id: string
  title: string
  sku: string | null
  price: string
  selectedOptions: { name: string; value: string }[]
}

export type GraphqlProduct = {
  id: string
  title: string
  handle: string
  descriptionHtml: string | null
  status: string
  options: { name: string; values: string[] }[]
  media: { nodes: ({ image?: { url: string } | null } | null)[] }
}

export const normalizeGraphqlVariant = (v: GraphqlVariant): ShopifyVariant => ({
  id: toNumericId(v.id),
  title: v.title,
  sku: v.sku?.trim() || null,
  price: v.price,
  options: Object.fromEntries(v.selectedOptions.map((o) => [o.name, o.value])),
})

export const normalizeGraphqlProduct = (
  p: GraphqlProduct,
  variants: GraphqlVariant[]
): ShopifyProduct => ({
  id: toNumericId(p.id),
  title: p.title,
  handle: p.handle,
  body_html: p.descriptionHtml,
  status: toStatus(p.status),
  options: p.options.map((o) => ({ name: o.name, values: o.values })),
  variants: variants.map(normalizeGraphqlVariant),
  image_urls: p.media.nodes.flatMap((n) => (n?.image?.url ? [n.image.url] : [])),
})

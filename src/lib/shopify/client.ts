import type { ShopifyProduct, ShopifySyncOptions } from "../types"
import {
  GraphqlProduct,
  GraphqlVariant,
  normalizeGraphqlProduct,
} from "./normalize"
import { getShopifyAccessSession, getShopifySession } from "./webhook"

const PRODUCTS_PAGE_SIZE = 50
const VARIANTS_PAGE_SIZE = 100

const VARIANT_FIELDS = `
  id title sku price
  selectedOptions { name value }
`

const PRODUCT_FIELDS = `
  id title handle descriptionHtml status
  options { name values }
  media(first: 20) { nodes { ... on MediaImage { image { url } } } }
  variants(first: ${VARIANTS_PAGE_SIZE}) {
    pageInfo { hasNextPage endCursor }
    nodes { ${VARIANT_FIELDS} }
  }
`

const PRODUCTS_QUERY = `
  query Products($cursor: String) {
    products(first: ${PRODUCTS_PAGE_SIZE}, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PRODUCT_FIELDS} }
    }
  }
`

const PRODUCT_BY_HANDLE_QUERY = `
  query ProductByHandle($handle: String!) {
    productByIdentifier(identifier: { handle: $handle }) { ${PRODUCT_FIELDS} }
  }
`

const MORE_VARIANTS_QUERY = `
  query MoreVariants($id: ID!, $cursor: String) {
    product(id: $id) {
      variants(first: ${VARIANTS_PAGE_SIZE}, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes { ${VARIANT_FIELDS} }
      }
    }
  }
`

const WEBHOOKS_QUERY = `
  query Webhooks($topics: [WebhookSubscriptionTopic!], $cursor: String) {
    webhookSubscriptions(first: 100, topics: $topics, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { id topic uri }
    }
  }
`

const CREATE_WEBHOOK_MUTATION = `
  mutation CreateWebhook($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
    webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
      userErrors { message }
    }
  }
`

const DELETE_WEBHOOK_MUTATION = `
  mutation DeleteWebhook($id: ID!) {
    webhookSubscriptionDelete(id: $id) {
      userErrors { message }
    }
  }
`

export type WebhookSubscription = { id: string; topic: string; uri: string }
type UserErrors = { userErrors: { message: string }[] }

function assertNoUserErrors(action: string, { userErrors }: UserErrors): void {
  if (!userErrors.length) return
  throw new Error(`Shopify could not ${action}: ${userErrors.map((error) => error.message).join("; ")}`)
}

type PageInfo = { hasNextPage: boolean; endCursor: string | null }
type VariantConnection = { pageInfo: PageInfo; nodes: GraphqlVariant[] }
type ProductNode = GraphqlProduct & { variants: VariantConnection }

export class ShopifyClient {
  constructor(private readonly options: ShopifySyncOptions) {}

  /** Walks every product in the shop, page by page. */
  async *listProducts(): AsyncGenerator<ShopifyProduct> {
    let cursor: string | null = null
    do {
      const data = await this.graphql<{ products: { pageInfo: PageInfo; nodes: ProductNode[] } }>(
        PRODUCTS_QUERY,
        { cursor }
      )

      for (const node of data.products.nodes) {
        const variants = await this.collectVariants(node)
        yield normalizeGraphqlProduct(node, variants)
      }
      cursor = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null
    } while (cursor)
  }

  /** Live fetch of one product by its URL handle (/products/<handle>). Null when it does not exist. */
  async getProductByHandle(handle: string): Promise<ShopifyProduct | null> {
    const data = await this.graphql<{ productByIdentifier: ProductNode | null }>(
      PRODUCT_BY_HANDLE_QUERY,
      { handle }
    )
    const node = data.productByIdentifier
    if (!node) return null
    return normalizeGraphqlProduct(node, await this.collectVariants(node))
  }

  /** Webhooks this Shopify app created through the API for these topics. */
  async listWebhooks(topics: readonly string[]): Promise<WebhookSubscription[]> {
    const subscriptions: WebhookSubscription[] = []
    let cursor: string | null = null
    do {
      const data: { webhookSubscriptions: { pageInfo: PageInfo; nodes: WebhookSubscription[] } } =
        await this.graphql(WEBHOOKS_QUERY, { topics, cursor })
      const { nodes, pageInfo } = data.webhookSubscriptions
      subscriptions.push(...nodes)
      cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null
    } while (cursor)
    return subscriptions
  }

  async createWebhook(topic: string, uri: string): Promise<void> {
    const data = await this.graphql<{ webhookSubscriptionCreate: UserErrors }>(CREATE_WEBHOOK_MUTATION, {
      topic,
      webhookSubscription: { uri, format: "JSON" },
    })
    assertNoUserErrors(`create the ${topic} webhook`, data.webhookSubscriptionCreate)
  }

  async deleteWebhook(id: string): Promise<void> {
    const data = await this.graphql<{ webhookSubscriptionDelete: UserErrors }>(DELETE_WEBHOOK_MUTATION, { id })
    assertNoUserErrors("remove the webhook", data.webhookSubscriptionDelete)
  }

  private async collectVariants(product: ProductNode): Promise<GraphqlVariant[]> {
    const variants = [...product.variants.nodes]
    let page = product.variants.pageInfo
    while (page.hasNextPage) {
      const data = await this.graphql<{ product: { variants: VariantConnection } }>(
        MORE_VARIANTS_QUERY,
        { id: product.id, cursor: page.endCursor }
      )
      variants.push(...data.product.variants.nodes)
      page = data.product.variants.pageInfo
    }
    return variants
  }

  private async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const shopify = getShopifySession(this.options)
    const session = await getShopifyAccessSession(this.options)
    const client = new shopify.clients.Graphql({ session })
    const response = await client.request<T>(query, { variables })

    if (response.errors) {
      const messages = Array.isArray(response.errors)
        ? response.errors.map((e) => (typeof e === "string" ? e : e.message)).join("; ")
        : JSON.stringify(response.errors)
      throw new Error(`Shopify GraphQL: ${messages}`)
    }
    return response.data as T
  }
}

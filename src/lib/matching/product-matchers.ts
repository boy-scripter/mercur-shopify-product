import type { MedusaContainer } from "@medusajs/framework/types"
import { PRODUCT_METADATA_KEY } from "../constants"
import { queryAll } from "../query"
import type { ShopifyProduct } from "../types"
import { ExistingProduct, loadProduct } from "./existing-product"

export type ProductMatchContext = {
  container: MedusaContainer
  shopify: ShopifyProduct
  /** product_id stored on the tracking row, if the product was synced before. */
  trackedProductId: string | null
}

/** One way of finding the master product a Shopify product belongs to. */
export interface ProductMatchStrategy {
  readonly name: string
  find(ctx: ProductMatchContext): Promise<ExistingProduct | null>
}

const belongsToOtherShopifyProduct = (product: ExistingProduct, shopifyId: string) => {
  const stored = product.metadata?.[PRODUCT_METADATA_KEY]
  return stored !== undefined && stored !== null && String(stored) !== shopifyId
}

/** 1. The product id we stored on the sync row last time. */
class TrackedProductStrategy implements ProductMatchStrategy {
  readonly name = "tracked-product-id"
  async find({ container, trackedProductId }: ProductMatchContext) {
    return trackedProductId ? loadProduct(container, trackedProductId) : null
  }
}

/** 2. metadata.shopify_product_id (verified after the query, never trusted blindly). */
class ProductMetadataStrategy implements ProductMatchStrategy {
  readonly name = "product-metadata"
  async find({ container, shopify }: ProductMatchContext) {
    const candidates = await queryAll<{ id: string; metadata: Record<string, unknown> | null }>(
      container,
      "product",
      ["id", "metadata"],
      { metadata: { [PRODUCT_METADATA_KEY]: shopify.id } }
    )
    const hit = candidates.find(
      (p) => String(p.metadata?.[PRODUCT_METADATA_KEY]) === shopify.id
    )
    return hit ? loadProduct(container, hit.id) : null
  }
}

// No SKU adoption strategy: a shared variant SKU must never claim an unrelated
// product. If nothing matches the tracked id or the metadata, we create fresh.
const strategies: ProductMatchStrategy[] = [
  new TrackedProductStrategy(),
  new ProductMetadataStrategy(),
]

export async function findExistingProduct(ctx: ProductMatchContext) {
  for (const strategy of strategies) {
    const product = await strategy.find(ctx)
    if (product && !belongsToOtherShopifyProduct(product, ctx.shopify.id)) return product
  }
  return null
}

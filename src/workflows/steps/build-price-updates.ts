import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import {
  SHOPIFY_SYNC_MODULE,
  STEP_MAX_RETRIES,
  VARIANT_METADATA_KEY,
} from "../../lib/constants"
import { loadProduct } from "../../lib/matching/existing-product"
import { matchVariant } from "../../lib/matching/variant-matchers"
import { OfferPrice, withShopifyPrice } from "../../lib/pricing"
import { queryAll } from "../../lib/query"
import type { ShopifyVariant } from "../../lib/types"
import type { ShopifySyncModuleService } from "../../modules/shopify-sync"
import type { UpdateOfferInput } from "./build-offer-plan"

export type PriceSyncInput = {
  shopify_product_id: string
  variants: Pick<ShopifyVariant, "id" | "sku" | "price">[]
}

/** Live Shopify prices -> new price on every vendor offer of the matching master variants. */
export const buildPriceUpdatesStep = createStep(
  { name: "build-shopify-price-updates", maxRetries: STEP_MAX_RETRIES },
  async (input: PriceSyncInput, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const { currencyCode } = service.getOptions()

    const row = await service.findByShopifyId(input.shopify_product_id)
    const product = row?.product_id ? await loadProduct(container, row.product_id) : null
    if (!product) return new StepResponse<UpdateOfferInput[]>([]) // not synced yet: nothing to update

    const claimed = new Set<string>()
    const variantByShopifyId = new Map<string, string>()
    for (const variant of input.variants) {
      const match = matchVariant(
        product.variants,
        { ...variant, title: "", options: {} },
        claimed
      )
      if (match) variantByShopifyId.set(variant.id, match.id)
    }

    const offers = await queryAll<{
      id: string
      variant_id: string
      metadata: Record<string, unknown> | null
      prices: (OfferPrice & { id: string })[]
    }>(
      container,
      "offer",
      [
        "id",
        "variant_id",
        "metadata",
        "prices.id",
        "prices.amount",
        "prices.currency_code",
        "prices.min_quantity",
        "prices.max_quantity",
      ],
      { variant_id: [...variantByShopifyId.values()] }
    )

    const updates: UpdateOfferInput[] = []
    for (const variant of input.variants) {
      const variantId = variantByShopifyId.get(variant.id)
      if (!variantId) continue
      for (const offer of offers) {
        // Offers a vendor created themselves are not ours to reprice.
        if (offer.variant_id !== variantId || !offer.metadata?.[VARIANT_METADATA_KEY]) continue
        updates.push({
          id: offer.id,
          prices: withShopifyPrice(offer.prices, currencyCode, Number(variant.price)),
        })
      }
    }
    return new StepResponse(updates)
  }
)
